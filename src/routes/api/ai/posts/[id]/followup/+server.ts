import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { posts, profiles } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { followupRequestSchema, parseBody } from '#lib/server/validation/api-schemas.ts';
import { createProfilePostFollowup } from '#lib/server/ai-chat/profile-post-followup.ts';
import { generateProfilePost } from '#lib/server/ai-chat/profile-post.ts';
import { POST_VERSIONS, type TrimmedTrail } from '#lib/server/ai-chat/entity-versions.ts';
import { removeReplacedTurn, writeInPlaceOf } from '#lib/server/ai-chat/replace-turn.ts';
import { trackGeneration } from '#lib/server/ai-chat/ai-generation-status.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const postId = parseIntParam(params.id, 'post');

	const post = await db.query.posts.findFirst({
		where: eq(posts.id, postId),
		columns: { id: true, profile_id: true }
	});
	const profile = post
		? await db.query.profiles.findFirst({
				where: eq(profiles.id, post.profile_id),
				columns: { user_id: true }
			})
		: null;
	if (!post || profile?.user_id !== user.id) {
		return json({ success: false, message: 'Post not found' }, { status: 404 });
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

	// Editing a message: drop it and everything after. If that took the turn
	// that started the thread, start the same kind of turn again with the
	// edited message as its brief (see the cheat sheet's route).
	let restartMode: 'auto' | 'advice' | null = null;
	let leftByAi = false;
	let replaced: TrimmedTrail | null = null;
	const setAiChat = (aiChatId: number | null) =>
		db.update(posts).set({ ai_chat_id: aiChatId }).where(eq(posts.id, postId));
	if (replaceVersionId) {
		const trimmed = await removeReplacedTurn(POST_VERSIONS, postId, {
			replaceVersionId,
			lastShownId
		});
		const { existed, removedSource, aiChatId } = trimmed;
		leftByAi = trimmed.leftByAi;
		replaced = trimmed.trail;
		if (!existed) {
			return json({ success: false, message: 'Version not found' }, { status: 404 });
		}
		await setAiChat(aiChatId);
		if (!aiChatId) restartMode = removedSource === 'ai_advice' ? 'advice' : 'auto';
	}

	const result = await trackGeneration('post', postId, mode ?? 'followup', () =>
		writeInPlaceOf(POST_VERSIONS, postId, replaced, setAiChat, () =>
			restartMode
				? generateProfilePost(postId, {
						mode: restartMode,
						instructions: followupRequest,
						leftByAi
					})
				: createProfilePostFollowup(
						postId,
						followupRequest,
						includeOriginalContext,
						updateContent,
						mode
					)
		)
	);

	if (!result.success) return json(result, { status: 422 });
	return json(result);
};
