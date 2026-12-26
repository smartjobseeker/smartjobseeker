import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles, project_stories } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { followupRequestSchema, parseBody } from '#lib/server/validation/api-schemas.ts';
import { createProfileStoryFollowup } from '#lib/server/ai-chat/profile-story-followup.ts';
import { generateProfileStory } from '#lib/server/ai-chat/profile-story.ts';
import { STORY_VERSIONS, type TrimmedTrail } from '#lib/server/ai-chat/entity-versions.ts';
import { removeReplacedTurn, writeInPlaceOf } from '#lib/server/ai-chat/replace-turn.ts';
import { trackGeneration } from '#lib/server/ai-chat/ai-generation-status.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const storyId = parseIntParam(params.id, 'story');

	// Verify ownership: story -> profile -> user.
	const story = await db.query.project_stories.findFirst({
		where: eq(project_stories.id, storyId),
		columns: { id: true, profile_id: true }
	});
	const profile = story
		? await db.query.profiles.findFirst({
				where: eq(profiles.id, story.profile_id),
				columns: { user_id: true }
			})
		: null;
	if (!story || profile?.user_id !== user.id) {
		return json(
			{ success: false, message: 'Story not found' },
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

	// Editing a version's message: drop it and everything after, then restore the
	// ai_chat pointer to the last remaining version. If the trim removed the turn
	// that STARTED the thread, there's nothing left to follow up on — restart the
	// same kind of turn with the edited message as its brief instead.
	let restartMode: 'generate' | 'advice' | null = null;
	let leftByAi = false;
	let replaced: TrimmedTrail | null = null;
	const setAiChat = (aiChatId: number | null) =>
		db.update(project_stories).set({ ai_chat_id: aiChatId }).where(eq(project_stories.id, storyId));
	if (replaceVersionId) {
		const trimmed = await removeReplacedTurn(STORY_VERSIONS, storyId, {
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

	const result = await trackGeneration('story', storyId, mode ?? 'followup', () =>
		writeInPlaceOf(STORY_VERSIONS, storyId, replaced, setAiChat, () =>
			restartMode
				? generateProfileStory(storyId, {
						mode: restartMode,
						instructions: followupRequest,
						leftByAi
					})
				: createProfileStoryFollowup(
						storyId,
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
