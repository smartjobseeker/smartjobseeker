import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { application_letters } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { followupRequestSchema, parseBody } from '#lib/server/validation/api-schemas.ts';
import { createApplicationLetterFollowup } from '#lib/server/ai-chat/application-letter-followup.ts';
import { generateApplicationLetter } from '#lib/server/ai-chat/application-letter.ts';
import { LETTER_VERSIONS, type TrimmedTrail } from '#lib/server/ai-chat/entity-versions.ts';
import { removeReplacedTurn, writeInPlaceOf } from '#lib/server/ai-chat/replace-turn.ts';
import { trackGeneration } from '#lib/server/ai-chat/ai-generation-status.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const letterId = parseIntParam(params.id, 'letter');

	// Verify ownership: letter -> application -> profile -> user
	const letter = await db.query.application_letters.findFirst({
		where: eq(application_letters.id, letterId),
		with: {
			application: {
				with: { profile: { columns: { user_id: true } } }
			}
		}
	});

	if (!letter || letter.application.profile.user_id !== user.id) {
		return json(
			{ success: false, message: 'Letter not found' },
			{
				status: 404
			}
		);
	}

	const {
		followupRequest,
		includeOriginalContext,
		updateContent,
		mode,
		replaceVersionId,
		lastShownId
	} = parseBody(followupRequestSchema, await request.json());

	// Before anything is removed: a message refused for credits must cost no text.
	await requireCredits(user.id, 5);

	// If replacing a version, delete it and all subsequent versions first, then
	// restore the ai_chat pointer to the last remaining version — via the engine.
	//
	// Editing the message of the turn that STARTED the thread is a special case:
	// the trim takes that turn's ai_chat with it, so there is nothing left to
	// follow up on. Restart the same kind of turn instead, with the edited
	// message as its brief, rather than failing with "does not have an ai_chats
	// yet". Only generate/advice can start a thread with a message attached.
	let restartMode: 'generate' | 'advice' | null = null;
	let leftByAi = false;
	let replaced: TrimmedTrail | null = null;
	const setAiChat = (aiChatId: number | null) =>
		db
			.update(application_letters)
			.set({ ai_chat_id: aiChatId })
			.where(eq(application_letters.id, letterId));
	if (replaceVersionId) {
		const trimmed = await removeReplacedTurn(LETTER_VERSIONS, letterId, {
			replaceVersionId,
			lastShownId
		});
		const { existed, removedSource, aiChatId } = trimmed;
		leftByAi = trimmed.leftByAi;
		replaced = trimmed.trail;
		if (!existed) {
			return json(
				{ success: false, message: 'Version not found' },
				{
					status: 404
				}
			);
		}
		await setAiChat(aiChatId);
		if (!aiChatId) {
			restartMode = removedSource === 'ai_advice' ? 'advice' : 'generate';
		}
	}

	const result = await trackGeneration('letter', letterId, mode ?? 'followup', () =>
		writeInPlaceOf(LETTER_VERSIONS, letterId, replaced, setAiChat, () =>
			restartMode
				? generateApplicationLetter(letterId, followupRequest, restartMode, leftByAi)
				: createApplicationLetterFollowup(
						letterId,
						followupRequest,
						includeOriginalContext,
						updateContent,
						mode
					)
		)
	);

	if (!result.success) {
		return json(result, { status: 422 });
	}

	return json(result);
};
