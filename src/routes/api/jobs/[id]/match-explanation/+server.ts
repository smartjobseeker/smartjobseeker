/**
 * POST /api/jobs/[id]/match-explanation: the summary, strengths and gaps of the
 * selected profile's match with this job, written now when Jev scored it and
 * nobody has opened it since (ai-chat/match-explanation.ts).
 *
 * A POST because it may write them, and called by the job page once the page
 * is open, never from its `load`: the app runs `load` when a link is hovered.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ensureMatchExplanation } from '#lib/server/ai-chat/match-explanation.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { accountMaySeeJob } from '#lib/server/jobs/job-access.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';

export const POST: RequestHandler = async ({ params, locals, cookies }) => {
	const user = requireAuth(locals);
	const jobId = parseIntParam(params.id, 'job');
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');
	// The job page's own rule (jobs/job-access.ts): a match row alone is not a
	// pass, and this sends the whole posting to the model.
	if (!isStaffViewer(locals) && !(await accountMaySeeJob(jobId, user.id))) {
		error(404, 'This job has no match for the selected profile');
	}
	await requireCredits(user.id, 1);

	let explanation;
	try {
		explanation = await ensureMatchExplanation(profileId, jobId);
	} catch (cause) {
		console.error(`[match-explanation] profile ${profileId}, job ${jobId}:`, cause);
		error(502, 'The match analysis could not be written. Try again in a moment.');
	}
	if (!explanation) error(404, 'This job has no match for the selected profile');
	return json(explanation);
};
