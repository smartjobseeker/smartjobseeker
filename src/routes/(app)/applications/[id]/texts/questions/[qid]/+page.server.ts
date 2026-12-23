import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { application_questions, applications } from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../../../profile/utils';
import {
	buildConversation,
	type ConversationEntry,
	deleteVersionEntry,
	ensureBaselineVersion,
	type DeleteScope,
	QUESTION_VERSIONS,
	recordVersionIfChanged,
	scoreVersionUse,
	trimVersionsAfter,
	type VersionSource
} from '#lib/server/ai-chat/entity-versions.ts';
import { isGenerating } from '#lib/server/ai-chat/ai-generation-status.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { TEXT_KINDS } from '#lib/server/texts/profile-texts.ts';

export const load: PageServerLoad = async ({ parent, params, locals }) => {
	const layoutData = await parent();
	const application = layoutData.application;

	const qid = parseInt(params.qid);
	if (isNaN(qid)) error(400, 'Invalid question ID');

	const question = application.application_questions?.find((q: { id: number }) => q.id === qid);
	if (!question) error(404, 'Question not found');

	// The version trail (oldest→newest) drives the timeline editor.
	let conversation = await buildConversation(QUESTION_VERSIONS, qid, {
		includeRetrievalDetail: isStaffViewer(locals)
	});

	// Answers created before the version trail existed (question_versions is new)
	// have no rows — surface the saved answer as an initial manual version so the
	// timeline isn't blank. Once any real version is recorded this no longer fires.
	if (conversation.length === 0 && question.answer) {
		const initial: ConversationEntry = {
			versionId: -1,
			type: 'manual_edit',
			content: question.answer,
			aiFeedback: null,
			userRequest: null,
			date: question.date_updated ?? question.date_created ?? null
		};
		conversation = [initial];
	}

	return {
		question,
		appId: parseInt(params.id),
		conversation,
		generating: await isGenerating('question', qid),
		// Without the agent the chat cannot add versions, and the page keeps its own AI steps.
		assistantWrites: config.assistantAgent
	};
};

/** Verify the question belongs to a profile the user owns; returns it or a fail. */
async function loadOwnedQuestion(
	locals: App.Locals,
	cookies: import('@sveltejs/kit').Cookies,
	appIdRaw: string,
	qidRaw: string
) {
	const user = locals.user;
	if (!user) {
		return { fail: fail(401, { error: 'Not authenticated' }) } as const;
	}

	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) {
		return { fail: fail(400, { error: 'No profile selected' }) } as const;
	}

	const appId = parseInt(appIdRaw);
	if (isNaN(appId)) {
		return { fail: fail(400, { error: 'Invalid application ID' }) } as const;
	}

	const qid = parseInt(qidRaw);
	if (isNaN(qid)) {
		return { fail: fail(400, { error: 'Invalid question ID' }) } as const;
	}

	const existing = await db.query.applications.findFirst({
		where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
	});
	if (!existing) {
		return { fail: fail(404, { error: 'Application not found' }) } as const;
	}

	const question = await db.query.application_questions.findFirst({
		where: and(eq(application_questions.id, qid), eq(application_questions.application_id, appId))
	});
	if (!question) {
		return { fail: fail(404, { error: 'Question not found' }) } as const;
	}

	return { question, qid, profileId } as const;
}

export const actions: Actions = {
	// Commit an answer as a new version. This is the timeline's version writer:
	// it sets the `answer` checkpoint and appends a version when the content
	// actually changed. AI turns append their own versions server-side.
	save: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedQuestion(locals, cookies, params.id, params.qid);
		if ('fail' in owned) return owned.fail;
		const { question, qid } = owned;

		const formData = await request.formData();
		const answer = (formData.get('content') as string | null)?.trim() || null;
		const deleteAfterVersionId = formData.get('deleteAfterVersionId');

		// Provenance hint from the editor: whether the committed content came from AI.
		const sourceRaw = formData.get('source');
		const source: VersionSource =
			sourceRaw === 'ai_generation' || sourceRaw === 'ai_revision' ? sourceRaw : 'manual_edit';

		// Saving a previous version removes everything recorded after it. What the
		// save is then a change *to* is the version it rewound onto, not the answer
		// the trimmed versions had left behind.
		let previousContent = question.answer;
		if (deleteAfterVersionId) {
			const afterId = parseInt(deleteAfterVersionId as string);
			if (!isNaN(afterId)) {
				const { remainingContent } = await trimVersionsAfter(QUESTION_VERSIONS, qid, afterId);
				previousContent = remainingContent;
			}
		}

		// Preserve a pre-version-era answer as a baseline before recording this save.
		await ensureBaselineVersion(QUESTION_VERSIONS, qid, question.answer);

		await db
			.update(application_questions)
			.set({
				answer,
				date_updated: new Date()
			})
			.where(eq(application_questions.id, qid));

		await recordVersionIfChanged(QUESTION_VERSIONS, {
			entityId: qid,
			newContent: answer,
			previousContent,
			source
		});

		return { success: true };
	},

	// Apply a specific version's content as the live answer, without trimming any
	// later versions — a non-destructive "use this version" pointer update. The
	// content already exists as a version, so no new version is recorded.
	applyVersion: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedQuestion(locals, cookies, params.id, params.qid);
		if ('fail' in owned) return owned.fail;
		const { qid, profileId } = owned;

		const formData = await request.formData();
		const content = (formData.get('content') as string | null)?.trim() || null;
		if (!content) return fail(400, { error: 'Nothing to apply' });

		// One definition of "put this text on the row", shared with the MCP verb
		// that asks for the same thing. Four copies of this update is what it
		// replaces, and the story's was the one worth not having twice: its
		// markdown has to fan back out into five columns.
		await TEXT_KINDS.question.setText(qid, profileId, content);
		scoreVersionUse(TEXT_KINDS.question.versions, qid, content);

		return { success: true };
	},

	// Remove one entry from the answer's version trail, rewinding the thread to
	// just before it. `scope` says whether the applicant's own message survives.
	deleteEntry: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedQuestion(locals, cookies, params.id, params.qid);
		if ('fail' in owned) return owned.fail;
		const { question, qid } = owned;

		const formData = await request.formData();
		const versionId = parseInt(formData.get('versionId') as string);
		if (isNaN(versionId)) return fail(400, { error: 'Invalid version' });
		const scope: DeleteScope = formData.get('scope') === 'response' ? 'response' : 'turn';

		const { existed, aiChatId, liveContent, rewind } = await deleteVersionEntry(
			QUESTION_VERSIONS,
			qid,
			versionId,
			{ scope, committedContent: question.answer }
		);
		if (!existed) return fail(404, { error: 'Version not found' });

		await db
			.update(application_questions)
			.set({
				ai_chat_id: aiChatId,
				// The answer only moves when the delete took the version it was
				// showing; a deliberate "use as answer" pick further back stands.
				...(rewind ? { answer: liveContent, date_updated: new Date() } : {})
			})
			.where(eq(application_questions.id, qid));

		return { success: true };
	},

	// Persist the question text — a separate concern from answer versioning.
	saveQuestionText: async ({ request, locals, cookies, params }) => {
		const owned = await loadOwnedQuestion(locals, cookies, params.id, params.qid);
		if ('fail' in owned) return owned.fail;
		const { qid } = owned;

		const formData = await request.formData();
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
			.where(eq(application_questions.id, qid));

		return { success: true };
	}
};
