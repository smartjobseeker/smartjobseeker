/** Whether this job's document is still being tailored: tailoring-run.svelte.ts asks. */
import { error, json } from '@sveltejs/kit';
import { tailoringRunState } from '#lib/server/profile/tailoring-run.ts';
import { getSelectedProfileId } from '../../../../profile/utils';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, cookies, params }) => {
	if (!locals.user) error(401, 'Not authenticated');
	const profileId = await getSelectedProfileId(cookies, locals.user.id);
	const applicationId = parseInt(params.id);
	if (!profileId || isNaN(applicationId)) error(404, 'Not found');

	// The key holds the profile, so another profile's application has no run here.
	return json(await tailoringRunState(profileId, applicationId), {
		headers: { 'cache-control': 'no-store' }
	});
};
