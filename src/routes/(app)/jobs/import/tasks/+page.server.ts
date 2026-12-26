import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { job_platforms, profiles, search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import { createImportTask } from '#lib/server/import-tasks/create-task.ts';
import { isDemoAccount } from '#lib/server/utils/api-helpers.ts';
import { toLoginMode } from '#lib/import-tasks/sign-in.ts';
import { z } from 'zod';
import { preferredPlaceSchema } from '#lib/server/validation/api-schemas.ts';
import type { PreferredPlace } from '#lib/data/places.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const profileId = layoutData.selectedProfile.id;
	const user = layoutData.user;

	const [searchTasksList, profile] = await Promise.all([
		db.query.search_tasks.findMany({
			where: eq(search_tasks.profile_id, profileId),
			with: {
				job_platform: true,
				platform_profile: true
			},
			orderBy: desc(search_tasks.date_created)
		}),
		(async () => {
			const p = await db.query.profiles.findFirst({
				where: eq(profiles.id, profileId),
				columns: {
					ui_preferences: true
				}
			});
			if (!p) throw new Error('Record not found');
			return p;
		})()
	]);
	const searchTasks = searchTasksList;

	const uiPrefs = (profile.ui_preferences as Record<string, unknown>) ?? {};

	// Devices for the new-task browser-control picker: own keys + devices a
	// contact has shared with this user. Mirrors the edit page so the add form
	// shows shared devices too. owner_user_id is null for own devices and the
	// device-owner's user id for shared devices, used to enforce the
	// credential/device-owner coupling at create time.
	interface DeviceOption {
		apiKeyId: number;
		apiKeyName: string;
		shared: boolean;
		owner_user_id: string | null;
	}
	const allApiKeys = await listApiKeys(user.id);
	const apiKeyDevices: DeviceOption[] = allApiKeys
		.filter((k) => !k.revoked)
		.map((k) => ({
			apiKeyId: k.id,
			apiKeyName: k.name,
			shared: false,
			owner_user_id: null
		}));
	if (user) {
		const sharedDevices = await listSharedWithMe(user.id);
		for (const share of sharedDevices) {
			const ownerName = share.api_key.owner?.name || share.api_key.owner?.email || 'Unknown';
			apiKeyDevices.push({
				apiKeyId: share.api_key.id,
				apiKeyName: `${share.api_key.name} (${ownerName})`,
				shared: true,
				owner_user_id: share.api_key.owner?.id ?? null
			});
		}
	}

	// Platforms the add-task form will offer.
	//
	// `search_page_url` used to be required here, on the assumption that every
	// import drives a search form. Curated-listing sites don't have one — their
	// landing page *is* the job list — and the requirement silently hid 12 of
	// the 26 published platforms, SvelteJobs among them, even though the form's
	// own help text names it as the example of a leave-keywords-empty site. The
	// scraper falls back to `url` for exactly this case, so the form can too.
	//
	// Plus the user's own custom sites, by ownership rather than by inference.
	// `created_by_user_id` is the authority; the third clause only keeps a
	// platform visible when one of this profile's existing tasks already points
	// at it, so a task created before the column existed does not lose its entry
	// in the dropdown.
	const ownPlatformIds = await db
		.selectDistinct({ id: search_tasks.platform_id })
		.from(search_tasks)
		.where(and(eq(search_tasks.profile_id, profileId), isNotNull(search_tasks.platform_id)));
	const ownIds = ownPlatformIds.map((r) => r.id).filter((id): id is number => id !== null);

	const importablePlatforms = await db
		.select({
			id: job_platforms.id,
			key: job_platforms.key,
			name: job_platforms.name,
			url: job_platforms.url,
			search_page_url: job_platforms.search_page_url,
			// Whether the site asks for a sign-in. The add form used to pin every
			// platform picked here to login_mode "none", which on a gated site
			// produces a task that can never log in and never says so; it now
			// derives the mode from this column instead.
			login_page_url: job_platforms.login_page_url,
			// `feed` platforms search the worker's ATS corpus: no browser, device
			// or sign-in. The add form hides those parts for them.
			fetch_mode: job_platforms.fetch_mode
		})
		.from(job_platforms)
		.where(
			or(
				eq(job_platforms.status, 'published'),
				eq(job_platforms.created_by_user_id, user.id),
				ownIds.length > 0 ? inArray(job_platforms.id, ownIds) : undefined
			)
		)
		.orderBy(asc(job_platforms.id));

	return {
		searchTasks,
		profileId,
		searchTaskSort: (uiPrefs.searchTaskSort as string) ?? 'added',
		localBrowserAllowed: config.localBrowserAllowed,
		serverBrowserProvider: config.browserProvider,
		defaultBrowserProvider: config.defaultBrowserProvider,
		defaultMaxJobs: config.defaultMaxJobs,
		apiKeyDevices,
		importablePlatforms,
		isDemo: isDemoAccount(user)
	};
};

export const actions: Actions = {
	create: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		const note = formData.get('note') as string;
		const search_url = formData.get('search_url') as string;
		const search_term = formData.get('search_term') as string;
		const search_location = formData.get('search_location') as string;
		const search_filters_raw = formData.get('search_filters') as string;
		let search_filters: Record<string, string | string[]> = {};
		if (search_filters_raw) {
			try {
				const parsed = JSON.parse(search_filters_raw);
				if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
					search_filters = Object.fromEntries(
						Object.entries(parsed).filter(([k, v]) => {
							if (typeof k !== 'string') return false;
							if (typeof v === 'string') return true;
							if (Array.isArray(v)) {
								return v.every((x) => typeof x === 'string');
							}
							return false;
						}) as [string, string | string[]][]
					);
				}
			} catch {
				// Malformed filter JSON — silently drop. The form always sends
				// valid JSON; bad input here means a client bug or tampering.
			}
		}
		// Picked places, as JSON from the picker; anything that is not a list of
		// places is dropped like malformed filters above.
		let search_places: PreferredPlace[] | null = null;
		const search_places_raw = formData.get('search_places') as string;
		if (search_places_raw) {
			try {
				const parsed = z
					.array(preferredPlaceSchema)
					.max(20)
					.safeParse(JSON.parse(search_places_raw));
				if (parsed.success && parsed.data.length) search_places = parsed.data;
			} catch {
				// Malformed JSON: no places.
			}
		}
		const search_remote_anywhere = formData.get('search_remote_anywhere') === 'true';
		const is_active = formData.get('is_active') !== 'false';

		// Platform data
		const platformId = formData.get('platform_id') as string;
		const platformUrl = formData.get('platform_url') as string;
		const platformName = formData.get('platform_name') as string;
		const platformIsNew = formData.get('platform_is_new') === 'true';
		const loginPageUrl = formData.get('login_page_url') as string;

		// Account on the platform (a username, never a password)
		const credentialId = formData.get('credential_id') as string;
		const newCredUsername = formData.get('new_credential_username') as string;

		// Which browser it runs on, and how much of the board it reads.
		const browserProvider = formData.get('browser_provider') as string;
		const number = (name: string) => {
			const value = parseInt((formData.get(name) as string) || '');
			return isNaN(value) ? null : value;
		};

		const outcome = await createImportTask(
			{
				site: {
					// NaN for one that is no number, which is refused like any id that
					// names no site.
					platformId: platformId ? parseInt(platformId) : null,
					isNew: platformIsNew,
					url: platformUrl || null,
					name: platformName || null,
					loginPageUrl: loginPageUrl || null
				},
				searchUrl: search_url,
				searchTerm: search_term,
				searchLocation: search_location,
				searchPlaces: search_places,
				searchRemoteAnywhere: search_remote_anywhere,
				searchFilters: search_filters,
				note,
				isActive: is_active,
				loginMode: toLoginMode(formData.get('login_mode')),
				account: {
					credentialId: number('credential_id'),
					newUsername: credentialId === 'new' ? newCredUsername || null : null
				},
				browserProvider: browserProvider || null,
				deviceId: number('sjsbrowser_api_key'),
				maxJobs: number('max_jobs'),
				skipFirst: number('skip_first'),
				stopAfterDuplicates: number('stop_after_duplicates'),
				skipExisting: formData.get('skip_existing') === 'true',
				keepMinimized: formData.get('keep_minimized') !== 'false',
				scheduleIntervalHours: number('schedule_interval_hours') || null
			},
			{ user, profileId }
		);
		if (!outcome.ok) return fail(outcome.status, { error: outcome.error });

		return { success: true, taskId: outcome.taskId };
	},

	delete: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);

		if (isNaN(id)) {
			return fail(400, { error: 'Invalid search ID' });
		}

		const existing = await db.query.search_tasks.findFirst({
			where: and(eq(search_tasks.id, id), eq(search_tasks.profile_id, profileId))
		});

		if (!existing) {
			return fail(404, { error: 'Job search not found' });
		}

		await db.delete(search_tasks).where(eq(search_tasks.id, id));

		return { success: true };
	}
};
