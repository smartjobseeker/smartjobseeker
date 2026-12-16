/**
 * What one upload of several postings added, with the way to take it back.
 *
 * The add page comes here after writing a batch (`add-job-batch.ts`). The
 * list is read from the batch id on the profile's `job_importers` rows, so it
 * shows what is still there: a job removed by hand since is gone from it, and
 * after an undo the list is empty.
 */
import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { getSelectedProfileId } from '../../../../profile/utils';
import { isBatchId, listJobBatch, undoJobBatch } from '#lib/server/jobs/add-job-batch.ts';

export const load: PageServerLoad = async ({ params, locals, cookies }) => {
	const user = locals.user;
	if (!user) error(401, 'Not authenticated');
	if (!isBatchId(params.batch)) error(404, 'Not found');
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	return { jobs: await listJobBatch(profileId, params.batch) };
};

export const actions: Actions = {
	undo: async ({ params, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });
		if (!isBatchId(params.batch)) return fail(404, { error: 'Not found' });
		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const { removed, kept } = await undoJobBatch(profileId, params.batch);
		return { undone: true, removed, kept };
	}
};
