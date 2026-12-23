import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { application_questions } from '#lib/server/db/schema.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { ownedText, textTimeline, versionActions } from '#lib/server/texts/text-page.ts';

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const layoutData = await parent();
	const application = layoutData.application;

	const qid = parseInt(params.qid);
	if (isNaN(qid)) error(400, 'Invalid question ID');

	const question = application.application_questions?.find((q: { id: number }) => q.id === qid);
	if (!question) error(404, 'Question not found');

	return {
		question,
		appId: parseInt(params.id),
		...(await textTimeline(
			'question',
			qid,
			{ text: question.answer, date: question.date_updated ?? question.date_created },
			isStaffViewer(locals)
		))
	};
};

export const actions: Actions = {
	...versionActions('question', (params) => ({ id: params.qid, applicationId: params.id })),

	// Persist the question text — a separate concern from answer versioning.
	saveQuestionText: async (event) => {
		const owned = await ownedText('question', event, event.params.qid, event.params.id);
		if ('fail' in owned) return owned.fail;

		const formData = await event.request.formData();
		const questionText = (formData.get('question') as string | null)?.trim();
		if (!questionText) {
			return fail(400, { error: 'Question text cannot be empty' });
		}

		await db
			.update(application_questions)
			.set({
				question: questionText,
				date_updated: new Date()
			})
			.where(eq(application_questions.id, owned.id));

		return { success: true };
	}
};
