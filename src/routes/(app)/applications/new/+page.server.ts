import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { getSelectedProfileId } from '../../profile/utils';
import { createApplication } from '#lib/server/applications/create.ts';
import { readManualJobForm } from '#lib/server/jobs/manual-job-form.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const layoutData = await parent();
	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		// Any filled job field turns this into a manual job + linked application;
		// an empty form keeps the original one-click blank-application behavior.
		// The pasted description is enriched the way the scraper's are, and the
		// reading of the parse token lives in manual-job-form.ts with the add-job
		// page's.
		const { job, hasJobDetails, parsed, reviewed } = await readManualJobForm(
			await request.formData(),
			profileId
		);

		const { applicationId } = await createApplication({
			profileId,
			job: hasJobDetails ? job : null,
			parsed,
			// Did the form the user submitted actually show them this parse? Only
			// then are its inputs authoritative; otherwise clearing a pre-filled
			// field would silently resurrect the parsed value.
			reviewed
		});

		redirect(302, `/applications/${applicationId}`);
	}
};
