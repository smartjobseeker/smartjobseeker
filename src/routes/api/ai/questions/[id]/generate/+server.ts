import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { application_questions } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { parseBody, questionGenerateSchema } from '#lib/server/validation/api-schemas.ts';
import { generateApplicationQuestionAnswer } from '#lib/server/ai-chat/application-question.ts';
import { trackGeneration } from '#lib/server/ai-chat/ai-generation-status.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const questionId = parseIntParam(params.id, 'question');

	// Verify ownership: question -> application -> profile -> user
	const question = await db.query.application_questions.findFirst({
		where: eq(application_questions.id, questionId),
		with: {
			application: {
				with: { profile: { columns: { user_id: true } } }
			}
		}
	});

	if (!question || question.application.profile.user_id !== user.id) {
		return json(
			{ success: false, message: 'Question not found' },
			{
				status: 404
			}
		);
	}

	// Optional body:
	//  - { mode } — which AI step to run (the timeline editor's first turn).
	//  - { instructions } — the applicant's brief for this turn.
	// An absent body keeps the defaults (generate).
	const body = await request.json().catch(() => ({}));
	const { mode, instructions } = parseBody(questionGenerateSchema, body);

	await requireCredits(user.id, 5);

	const result = await trackGeneration('question', questionId, mode, () =>
		generateApplicationQuestionAnswer(questionId, {
			mode,
			instructions
		})
	);

	if (!result.success) {
		return json(result, { status: 422 });
	}

	return json(result);
};
