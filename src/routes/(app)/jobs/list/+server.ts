import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getSelectedProfileId } from '../../profile/utils';
import {
	JOB_LIST_PAGE_SIZE,
	listJobs,
	markJobsShown,
	parseJobListFilters
} from '#lib/server/job/list-jobs.ts';

/**
 * GET /jobs/list — the next jobs for infinite scroll on /jobs.
 * Takes the /jobs page's filters and sort, and `offset`: how many jobs of the
 * list as it is now come before these. Returns the same shape, via `listJobs`.
 */
export const GET: RequestHandler = async ({ url, locals, cookies }) => {
	const user = locals.user;
	if (!user) return json({ error: 'Not authenticated' }, { status: 401 });

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) {
		return json({ error: 'No profile selected' }, { status: 400 });
	}

	const filters = parseJobListFilters(url);
	const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '') || 0);

	const { jobs, matchesByJobId, savedJobIds, rejectedJobIds, foundForYouJobIds, totalCount } =
		await listJobs(profileId, filters, offset, JOB_LIST_PAGE_SIZE);
	await markJobsShown(
		profileId,
		jobs.map((j: { id: number }) => j.id)
	).catch((err) => console.warn('[jobs] could not stamp shown_at:', err));

	return json({
		jobs,
		matchesByJobId,
		savedJobIds,
		rejectedJobIds,
		foundForYouJobIds,
		hasMore: offset + jobs.length < totalCount
	});
};
