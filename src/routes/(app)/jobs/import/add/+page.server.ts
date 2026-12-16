/**
 * Add a job by hand, without an application: paste a posting, check what was
 * read from it, and the job joins the jobs list and is matched like one a
 * search task brought in.
 *
 * The form is `PastedJobForm.svelte`, the one /applications/new uses; the
 * job is written by `insertManualJob`, the one that page uses too. What this
 * door adds is the duplicate check: an application is always for a new job
 * row, but a job added to the list should not quietly be a second copy of
 * one the profile already holds.
 */
import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { getSelectedProfileId } from '../../../profile/utils';
import { insertManualJob } from '#lib/server/jobs/add-manual-job.ts';
import { findHeldDuplicate } from '#lib/server/jobs/held-duplicate.ts';
import { readManualJobForm } from '#lib/server/jobs/manual-job-form.ts';

export const load: PageServerLoad = async () => ({});

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const formData = await request.formData();
		const { job, hasJobDetails, parsed, reviewed } = await readManualJobForm(formData, profileId);
		if (!hasJobDetails) {
			return fail(400, { error: 'Paste the posting, or fill in at least a title.' });
		}

		// What the job will be stored as: the parse fills what the user left
		// blank, unless they reviewed it, as in insertManualJob.
		const pick = (sent: string | null | undefined, fromParse: string | null | undefined) =>
			reviewed ? (sent ?? null) : (sent ?? fromParse ?? null);
		if (formData.get('add_anyway') !== '1') {
			const duplicate = await findHeldDuplicate(profileId, {
				source_url: pick(job.source_url, parsed?.source_url),
				title: pick(job.title, parsed?.title),
				company: pick(job.company, parsed?.company)
			});
			if (duplicate) return fail(409, { duplicate });
		}

		const jobId = await insertManualJob(profileId, job, parsed, reviewed);
		redirect(303, `/jobs/${jobId}`);
	}
};
