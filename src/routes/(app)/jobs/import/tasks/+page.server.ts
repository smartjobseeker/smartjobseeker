import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import { createQuickTask } from '#lib/server/import-tasks/quick-task.ts';
import { dailyPicks } from '#lib/server/import-tasks/daily-picks.ts';
import { deleteImportTask } from '#lib/server/import-tasks/delete-task.ts';
import { suggestedSearch } from '#lib/server/import-tasks/search-preview.ts';
import { siteRecords } from '#lib/server/import-tasks/site-record.ts';
import { sitesOffered } from '#lib/server/import-tasks/sites-offered.ts';
import { SITE_COLUMNS } from '#lib/server/job-platforms/columns.ts';
import { isDemoAccount } from '#lib/server/utils/api-helpers.ts';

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
				job_platform: { columns: SITE_COLUMNS }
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
	// device-owner's user id for shared devices.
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
	const offered = await sitesOffered(user.id, profileId);
	const records = await siteRecords(
		offered.map((site) => site.id),
		user.id
	);
	const importablePlatforms = offered.map(
		({ id, key, name, url, search_page_url, login_page_url, sign_in_first, fetch_mode }) => ({
			id,
			key,
			name,
			url,
			search_page_url,
			login_page_url,
			sign_in_first,
			fetch_mode,
			often_fails: records.get(id)?.verdict === 'not_working'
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
		apiKeyDevices,
		importablePlatforms,
		suggestedSearch: await suggestedSearch(profileId),
		// Nothing is found for a demo account (its background work is off).
		dailyPicks: !user || isDemoAccount(user) ? null : await dailyPicks(profileId, user.id),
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

		// Sites from the list by their id, or one by its address. The places and
		// filters are worked out from the match settings (quick-task.ts).
		const formData = await request.formData();
		const address = ((formData.get('address') as string) || '').trim();
		const keywords = ((formData.get('keywords') as string) || '').trim() || null;
		const platformIds = [...new Set(formData.getAll('platform_id').map(Number))].filter(
			(id) => Number.isInteger(id) && id > 0
		);
		if (!address && platformIds.length === 0) {
			return fail(400, { error: 'Pick a job board first.' });
		}

		const sites = address ? [{ address }] : platformIds.map((platformId) => ({ platformId }));
		const taskIds: number[] = [];
		for (const site of sites) {
			const outcome = await createQuickTask(site, keywords, { user, profileId });
			// The ones made before it stay, and are in the list.
			if (!outcome.ok) {
				const error = taskIds.length
					? `Only ${taskIds.length} of ${sites.length} imports were added. ${outcome.error}`
					: outcome.error;
				return fail(outcome.status, { error });
			}
			taskIds.push(outcome.taskId);
		}

		return { success: true, taskIds };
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
