/**
 * The project interview: questions, a draft from the answers, and the answers
 * kept as a note (profile/project-interview.ts).
 *
 * One endpoint with a `step`, since all three load the same context and check
 * the same ownership. None of them writes the entry: a draft comes back to the
 * editor, which applies what the applicant ticks through its own save path,
 * and only then asks for the note.
 *
 * Role projects only for now: the questions and the draft are about work done
 * in a role, with the role's own entry as context. The draft's `outcome` is
 * prose the editor adds as achievements, one per paragraph.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { requireRowActor } from '#lib/server/profile/write-http.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';
import { requireDocumentQuota } from '#lib/server/billing/require-document-quota.ts';
import {
	askInterviewQuestions,
	cleanAnswers,
	interviewNote,
	loadInterviewContext,
	saveInterviewNote,
	writeFromInterview
} from '#lib/server/profile/project-interview.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	if (params.kind !== 'work_experience_project') {
		error(400, 'The interview is for the projects of a role.');
	}
	const projectId = parseIntParam(params.id, 'project');
	await requireRowActor('work_experience_project', projectId, user.id);

	const body = (await request.json().catch(() => ({}))) as { step?: unknown; answers?: unknown };
	const answers = cleanAnswers(body.answers);

	const ctx = await loadInterviewContext(projectId);
	if (!ctx) error(404, 'Project not found');

	switch (body.step) {
		case 'questions': {
			await requireCredits(user.id, 1);
			const questions = await askInterviewQuestions(ctx, answers);
			// No questions after some answers is the model saying it has enough.
			if (!questions && answers.length === 0) {
				error(502, 'The model did not return any questions. Try again.');
			}
			return json({ questions: questions ?? [] });
		}
		case 'write': {
			if (answers.length === 0) error(400, 'Answer at least one question first.');
			await requireCredits(user.id, 2);
			const draft = await writeFromInterview(ctx, answers);
			if (!draft) error(502, 'The model did not return a usable draft. Try again.');
			return json(draft);
		}
		case 'save': {
			if (answers.length === 0) error(400, 'There are no answers to keep.');
			const note = interviewNote(ctx.project.name, answers, new Date());
			await requireDocumentQuota(user.id, note.text.length, 1);
			await requireCredits(user.id, 1);
			const saved = await saveInterviewNote(ctx, answers);
			return json({ note: saved });
		}
		default:
			error(400, 'Unknown step.');
	}
};
