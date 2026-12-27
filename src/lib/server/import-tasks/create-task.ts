/**
 * Creating an import task: every rule about what one may hold, for the form and
 * for whatever else makes one.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { DEMO_ADDRESS_REFUSED, isDemoAccount } from '#lib/server/utils/demo-account.ts';
import { isTaskBrowserProvider } from '#lib/import-tasks/readiness.ts';
import {
	LOGIN_PAGE_URL_MAX,
	SEARCH_PAGE_URL_MAX,
	resolveCustomSiteSearchUrl
} from '#lib/import-tasks/custom-site.ts';
import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
import type { LoginMode } from '#lib/import-tasks/sign-in.ts';
import type { PreferredPlace } from '#lib/data/places.ts';
import { accountUsable, addAccount, bindAccountToProfile, deviceFitsAccount } from './accounts.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';
import { DEFAULT_SCHEDULE_HOUR, firstScheduledRun } from './schedule.ts';
import { type ChosenSite, resolveSite } from './site.ts';

export interface NewImportTask {
	site: ChosenSite;
	/** An address to search at, for a site added by its address. */
	searchUrl: string | null;
	/**
	 * Optional: listing-only platforms (SvelteJobs, X-Team) have no search input
	 * to fill, so the scraper just opens the page and reads it.
	 */
	searchTerm: string | null;
	searchLocation: string | null;
	searchPlaces: PreferredPlace[] | null;
	searchRemoteAnywhere: boolean;
	searchFilters: Record<string, string | string[]>;
	note: string | null;
	isActive: boolean;
	loginMode: LoginMode;
	/** The account to sign in with: a saved one, or a username to save. */
	account: { credentialId: number | null; newUsername: string | null };
	browserProvider: string | null;
	deviceId: number | null;
	maxJobs: number | null;
	skipFirst: number | null;
	stopAfterDuplicates: number | null;
	skipExisting: boolean;
	keepMinimized: boolean;
	scheduleIntervalHours: number | null;
}

const text = (value: string | null | undefined) => value?.trim() || null;

/** Whether the task would open an address its maker named, rather than a listed site's. */
function bringsAddress({ site, searchUrl }: NewImportTask): boolean {
	return site.isNew || !!text(site.url) || !!text(site.loginPageUrl) || !!text(searchUrl);
}

export async function createImportTask(
	input: NewImportTask,
	who: { user: ImportTaskUser; profileId: number }
): Promise<{ ok: true; taskId: number } | Refused> {
	const { site } = input;
	const { user, profileId } = who;

	if (isDemoAccount(user) && bringsAddress(input)) return refuse(403, DEMO_ADDRESS_REFUSED);

	// All three end up as a navigation target for a real browser, so none may
	// point inside our own network. See public-url.ts.
	for (const [label, candidate] of [
		['site address', site.url],
		['search URL', input.searchUrl],
		['login page URL', site.loginPageUrl]
	] as const) {
		if (!candidate?.trim()) continue;
		const verdict = checkPublicHttpUrl(candidate);
		if (!verdict.ok) return refuse(400, `That ${label} can't be used: ${verdict.reason}`);
	}

	// `job_platforms.login_page_url` is varchar(255) and there is nowhere else to
	// put it, so an over-long one is a refusal rather than a 500 on insert. The
	// search URL has somewhere to fall back to (see below), so its length is
	// handled there instead.
	if ((text(site.loginPageUrl)?.length ?? 0) > LOGIN_PAGE_URL_MAX) {
		return refuse(400, `That login page URL is too long (over ${LOGIN_PAGE_URL_MAX} characters).`);
	}

	if (input.browserProvider) {
		// An unknown provider string reaches getBrowserProvider() as an override
		// and silently becomes the local Chrome container, and "local" itself must
		// respect SJS_LOCAL_BROWSER_ALLOWED rather than only being hidden from the
		// picker. The PATCH endpoint's schema holds the same list.
		if (!isTaskBrowserProvider(input.browserProvider)) {
			return refuse(400, `Unknown browser provider "${input.browserProvider}".`);
		}
		if (input.browserProvider === 'local' && !config.localBrowserAllowed) {
			return refuse(400, 'The local browser is not available on this server.');
		}
	}

	// For a site added by its address, the pasted URL is the site's search page:
	// a brand-new platform gets it as `search_page_url`, and the keyword box has
	// somewhere to type. A platform picked from the list keeps its curated one.
	//
	// `search_page_url` is varchar(512) while `search_tasks.search_url` is text,
	// so a URL past that length can only live on the task.
	const pastedSearchUrl = text(input.searchUrl);
	const searchPageUrl =
		site.isNew && pastedSearchUrl && pastedSearchUrl.length <= SEARCH_PAGE_URL_MAX
			? pastedSearchUrl
			: null;
	const platform = await resolveSite(
		site,
		{ userId: user.id, profileId, isAdmin: !!user.is_admin },
		searchPageUrl
	);

	// A task with no platform can never run (the scraper loads the platform row by
	// id, and starting one refuses without it), so refuse here rather than hand
	// back a task that looks saved and is permanently stuck.
	if (!platform && site.url) {
		return refuse(400, `Could not read a site address from "${site.url}".`);
	}
	// Deleted between page load and submit, not open to this account, or
	// tampered with.
	if (!platform && site.platformId !== null) {
		return refuse(400, 'That site is no longer available. Pick another one.');
	}

	// Whether the task keeps a `search_url` of its own: see custom-site.ts for
	// why a URL and keywords cannot both stand.
	const searchTerm = text(input.searchTerm);
	const searchUrl = resolveCustomSiteSearchUrl({
		platformIsNew: site.isNew,
		pastedUrl: pastedSearchUrl,
		platformSearchPageUrl: platform?.searchPageUrl ?? null,
		platformName: platform?.name ?? 'that site',
		searchTerm
	});
	if (!searchUrl.ok) return refuse(400, searchUrl.error);

	const accountId = platform ? await resolveAccount(input.account, platform.id, who) : null;

	// One of the user's own devices, or one a contact shared with them. A device
	// that does not go with the account is dropped rather than refused: the user
	// can pick again on the task's page.
	const deviceId =
		input.deviceId !== null &&
		(await hasDeviceAccess(input.deviceId, user.id)) &&
		(await deviceFitsAccount(accountId, input.deviceId, user.id)) === 'fits'
			? input.deviceId
			: null;

	// The configured default is operator input, so it is not refused the way the
	// user's pick is. But a server that forbids the local browser should not have
	// its own default write "local" either. Null defers to whatever the server
	// resolves when the task runs.
	const defaultBrowserProvider =
		config.defaultBrowserProvider === 'local' && !config.localBrowserAllowed
			? null
			: config.defaultBrowserProvider;

	const [task] = await db
		.insert(search_tasks)
		.values({
			note: text(input.note),
			search_url: searchUrl.searchUrl,
			search_term: searchTerm,
			search_location: text(input.searchLocation),
			search_places: input.searchPlaces,
			search_remote_anywhere: input.searchRemoteAnywhere,
			search_filters: input.searchFilters,
			platform_id: platform?.id ?? null,
			platform_profile_id: accountId,
			login_mode: input.loginMode,
			is_active: input.isActive,
			profile_id: profileId,
			status: 'idle',
			browser_provider: input.browserProvider || defaultBrowserProvider,
			sjsbrowser_api_key: deviceId,
			max_jobs: input.maxJobs && Math.min(input.maxJobs, MAX_JOBS_PER_RUN),
			skip_first: input.skipFirst,
			stop_after_duplicates: input.stopAfterDuplicates,
			skip_existing: input.skipExisting,
			keep_minimized: input.keepMinimized,
			schedule_interval_hours: input.scheduleIntervalHours,
			next_scheduled_run: input.scheduleIntervalHours
				? await firstScheduledRun(user.id, DEFAULT_SCHEDULE_HOUR, platform?.fetchMode)
				: null,
			date_created: new Date()
		})
		.returning();

	return { ok: true, taskId: task.id };
}

/** The profile's row for the picked or typed account; null for none, or one it may not use. */
async function resolveAccount(
	account: NewImportTask['account'],
	platformId: number,
	{ user, profileId }: { user: ImportTaskUser; profileId: number }
): Promise<number | null> {
	let credentialId: number | null = null;
	if (account.newUsername) {
		credentialId = await addAccount(user.id, platformId, account.newUsername);
	} else if (
		account.credentialId !== null &&
		(await accountUsable(account.credentialId, platformId, user.id))
	) {
		credentialId = account.credentialId;
	}
	return credentialId === null ? null : bindAccountToProfile(profileId, platformId, credentialId);
}
