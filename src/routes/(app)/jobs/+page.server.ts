import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { asc, eq, inArray, or, sql } from 'drizzle-orm';
import { dbDirect as db, queryRaw, sqlJoin } from '#lib/server/db/index.ts';
import { job_platforms } from '#lib/server/db/schema.ts';
import { PLATFORM_PAUSED } from '#lib/job-platforms/taxonomy.ts';
import { getProfileSkillLevels } from '#lib/server/job/match-utils.ts';
import { getSelectedProfileId } from '../profile/utils';
import { rejectJob, saveJob, unrejectJob, unsaveJob } from '#lib/server/job/job-actions.ts';
import { visibleJobsOnly } from '#lib/server/jobs/job-access.ts';
import {
	buildJsonFilters,
	buildScoreFilter,
	JOB_LIST_PAGE_SIZE,
	listJobs,
	markJobsShown,
	parseJobListFilters
} from '#lib/server/job/list-jobs.ts';
import { isThinProfile } from '#lib/server/profile/thin-profile.ts';
import { takeWantedPage } from '#lib/server/auth/wanted-page.ts';
import { firstPicks } from '#lib/server/job/first-picks.ts';
import { dailyPicks } from '#lib/server/import-tasks/daily-picks.ts';
import { isDemoAccount } from '#lib/server/utils/demo-account.ts';
import { JOBS_DEP } from './jobs-dep';

export const load: PageServerLoad = async ({ parent, url, locals, cookies, depends }) => {
	depends(JOBS_DEP);
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const profileId = layoutData.selectedProfile.id;

	const filters = parseJobListFilters(url);
	const page = Math.max(1, parseInt(url.searchParams.get('page') || '1') || 1);
	const limit = JOB_LIST_PAGE_SIZE;
	const offset = (page - 1) * limit;

	const {
		jobs,
		matchesByJobId,
		savedJobIds,
		rejectedJobIds,
		foundForYouJobIds,
		totalCount,
		pay,
		markedHidden
	} = await listJobs(profileId, filters, offset, limit);
	// The page is what shows them; a failed stamp must not cost the page.
	await markJobsShown(
		profileId,
		jobs.map((j: { id: number }) => j.id)
	).catch((err) => console.warn('[jobs] could not stamp shown_at:', err));

	// Get all platforms for filter dropdown. The feed platforms are drafts (out
	// of the picker since corpus picks) but every pick carries one, so the
	// filter keeps them, as it keeps a paused board's jobs from before.
	const platforms = await db.query.job_platforms.findMany({
		where: or(
			inArray(job_platforms.status, ['published', PLATFORM_PAUSED]),
			eq(job_platforms.fetch_mode, 'feed')
		),
		columns: { id: true, name: true },
		orderBy: asc(job_platforms.name)
	});

	// Load user's skill proficiency levels for highlighting
	const profileSkillLevels = await getProfileSkillLevels(profileId);
	// A profile with no roles gets early scores, not verdicts (thin-profile.ts).
	const thinProfile = await isThinProfile(profileId);

	// A new profile comes here from the questions it was asked, and its first
	// jobs come in while the page is open (FirstPicksPanel.svelte).
	const finder = locals.user && !isDemoAccount(locals.user) ? locals.user : null;
	const first = finder ? await firstPicks(profileId) : null;
	// What an empty list can say about the jobs that come by themselves.
	const daily = finder && totalCount === 0 ? await dailyPicks(profileId, finder.id) : null;

	return {
		jobs,
		platforms,
		totalCount,
		offset,
		savedJobIds,
		rejectedJobIds,
		foundForYouJobIds,
		matchesByJobId,
		profileSkillLevels,
		thinProfile,
		pay,
		markedHidden,
		firstPicks: first?.running ? first : null,
		dailyPicks: daily?.enabled ? { needs: daily.needs, last: daily.last } : null,
		// Offered once, where a new profile lands (wanted-page.ts).
		wantedPage: url.searchParams.get('created') === 'true' ? takeWantedPage(cookies) : null,
		filters: {
			status: filters.status,
			search: filters.search,
			platform: filters.platform,
			workLocation: filters.workLocation,
			jobType: filters.jobType,
			minScore: filters.minScore,
			datePosted: filters.datePosted,
			sort: filters.sort,
			pay: filters.pay
		}
	};
};

function parseJobId(formData: FormData) {
	const jobId = parseInt(formData.get('jobId') as string);
	if (isNaN(jobId)) return null;
	return jobId;
}

async function getAuthProfileId(locals: App.Locals, cookies: import('@sveltejs/kit').Cookies) {
	const user = locals.user;
	if (!user) return null;
	return getSelectedProfileId(cookies, user.id);
}

async function countMatchingJobs(profileId: number, url: URL): Promise<number> {
	const search = url.searchParams.get('q') || '';
	const platform = url.searchParams.get('platform') || '';
	const workLocation = url.searchParams.get('workLocation') || '';
	const jobType = url.searchParams.get('jobType') || '';
	const minScore = url.searchParams.get('minScore') || '';
	const datePosted = url.searchParams.get('datePosted') || '';
	const status = url.searchParams.get('status') || '';

	const jsonFilter = buildJsonFilters(workLocation, jobType);

	let searchFilter = sql`TRUE`;
	if (search) {
		const searchPattern = `%${search}%`;
		searchFilter = sql`(
      j.title ILIKE ${searchPattern}
      OR j.company ILIKE ${searchPattern}
      OR j.office_location ILIKE ${searchPattern}
      OR j.job_description ILIKE ${searchPattern}
    )`;
	}

	let platformFilter = sql`TRUE`;
	if (platform) {
		const platformIds = platform
			.split(',')
			.map((id) => parseInt(id.trim()))
			.filter((id) => !isNaN(id));
		if (platformIds.length === 1) {
			platformFilter = sql`j.job_platform_id = ${platformIds[0]}`;
		} else if (platformIds.length > 1) {
			platformFilter = sql`j.job_platform_id IN (${sqlJoin(platformIds)})`;
		}
	}

	let dateFilter = sql`TRUE`;
	if (datePosted) {
		const days = parseInt(datePosted);
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - days);
		dateFilter = sql`j.date_posted >= ${cutoffDate}`;
	}

	const statusValues = status
		? status
				.split(',')
				.map((v) => v.trim())
				.filter(Boolean)
		: [];
	const { filter: scoreFilter } = buildScoreFilter(minScore);

	let statusFilter = sql`TRUE`;
	let statusJoin = sql``;

	if (statusValues.length > 0) {
		statusJoin = sql`JOIN job_statuses js ON js.profile_id = jm.profile_id AND js.job_id = jm.job_id`;
		if (statusValues.length === 1) {
			statusFilter = sql`js.status = ${statusValues[0]}`;
		} else {
			statusFilter = sql`js.status IN (${sqlJoin(statusValues)})`;
		}
	}

	const result = await queryRaw<{ cnt: bigint }>(sql`
    SELECT COUNT(*) as cnt
    FROM job_matches jm
    JOIN jobs j ON j.id = jm.job_id
    ${statusJoin}
    WHERE jm.profile_id = ${profileId}
    AND ${statusFilter}
    AND ${scoreFilter}
    AND ${searchFilter}
    AND ${platformFilter}
    AND ${dateFilter}
    AND ${jsonFilter}
    ${visibleJobsOnly(profileId)}
  `);

	return Number(result[0]?.cnt ?? 0);
}

export const actions: Actions = {
	saveJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return saveJob(profileId, jobId);
	},

	unsaveJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return unsaveJob(profileId, jobId);
	},

	rejectJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return rejectJob(profileId, jobId);
	},

	unrejectJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return unrejectJob(profileId, jobId);
	},

	clearMatchData: async ({ locals, cookies, url }) => {
		if (!locals.user?.is_staff) {
			return fail(403, { error: 'Staff access required' });
		}

		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });

		const count = await countMatchingJobs(profileId, url);

		if (count === 0) {
			return fail(400, { error: 'No matched jobs found for current filters' });
		}

		// Delete match rows so jobs get re-scored from scratch
		const search = url.searchParams.get('q') || '';
		const platform = url.searchParams.get('platform') || '';
		const workLocation = url.searchParams.get('workLocation') || '';
		const jobType = url.searchParams.get('jobType') || '';
		const minScore = url.searchParams.get('minScore') || '';
		const datePosted = url.searchParams.get('datePosted') || '';
		const status = url.searchParams.get('status') || '';

		const jsonFilter = buildJsonFilters(workLocation, jobType);

		let searchFilter = sql`TRUE`;
		if (search) {
			const searchPattern = `%${search}%`;
			searchFilter = sql`(
        j.title ILIKE ${searchPattern}
        OR j.company ILIKE ${searchPattern}
        OR j.office_location ILIKE ${searchPattern}
        OR j.job_description ILIKE ${searchPattern}
      )`;
		}

		let platformFilter = sql`TRUE`;
		if (platform) {
			const platformIds = platform
				.split(',')
				.map((id) => parseInt(id.trim()))
				.filter((id) => !isNaN(id));
			if (platformIds.length === 1) {
				platformFilter = sql`j.job_platform_id = ${platformIds[0]}`;
			} else if (platformIds.length > 1) {
				platformFilter = sql`j.job_platform_id IN (${sqlJoin(platformIds)})`;
			}
		}

		let dateFilter = sql`TRUE`;
		if (datePosted) {
			const days = parseInt(datePosted);
			const cutoffDate = new Date();
			cutoffDate.setDate(cutoffDate.getDate() - days);
			dateFilter = sql`j.date_posted >= ${cutoffDate}`;
		}

		const statusValues = status
			? status
					.split(',')
					.map((v) => v.trim())
					.filter(Boolean)
			: [];
		const { filter: scoreFilter } = buildScoreFilter(minScore);

		let statusFilter = sql`TRUE`;
		let statusJoin = sql``;

		if (statusValues.length > 0) {
			statusJoin = sql`JOIN job_statuses js ON js.profile_id = jm.profile_id AND js.job_id = jm.job_id`;
			if (statusValues.length === 1) {
				statusFilter = sql`js.status = ${statusValues[0]}`;
			} else {
				statusFilter = sql`js.status IN (${sqlJoin(statusValues)})`;
			}
		}

		// Flag rather than delete — see job_matches.rescore_requested_at. The old
		// score stays visible until the matcher replaces it.
		await queryRaw(sql`
      UPDATE job_matches jm
      SET rescore_requested_at = NOW()
      FROM jobs j ${statusJoin}
      WHERE j.id = jm.job_id
      AND jm.profile_id = ${profileId}
      AND ${statusFilter}
      AND ${scoreFilter}
      AND ${searchFilter}
      AND ${platformFilter}
      AND ${dateFilter}
      AND ${jsonFilter}
    `);

		return { success: true, action: 'clearMatchData', clearedCount: count };
	}
};
