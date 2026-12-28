import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import { createImportTask } from '#lib/server/import-tasks/create-task.ts';
import { deleteImportTask } from '#lib/server/import-tasks/delete-task.ts';
import { sitesOffered } from '#lib/server/import-tasks/sites-offered.ts';
import { SITE_COLUMNS } from '#lib/server/job-platforms/columns.ts';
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
				job_platform: { columns: SITE_COLUMNS },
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

	// Platforms the add-task form will offer. A site needs no `search_page_url`
	// to be here: a curated-listing site's landing page *is* the job list, and the
	// scraper falls back to `url` for it.
	const importablePlatforms = (await sitesOffered(user.id, profileId)).map(
		({ id, key, name, url, search_page_url, login_page_url, fetch_mode }) => ({
			id,
			key,
			name,
			url,
			search_page_url,
			login_page_url,
			fetch_mode
		})
	);

	return {
		searchTasks,
		profileId,
		searchTaskSort: (uiPrefs.searchTaskSort as string) ?? 'added',
		localBrowserAllowed: config.localBrowserAllowed,
		serverBrowserProvider: config.browserProvider,
		browserImport: config.browserImport,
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

		const refused = await deleteImportTask(id);
		if (refused) return fail(409, { error: refused });

		return { success: true };
	}
};
