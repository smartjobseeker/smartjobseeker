/**
 * Follow-up turns in a blog post's AI thread.
 *
 * Mirrors profile-cheatsheet-followup.ts: each turn chains the ai_chat thread
 * and records a post_versions row through the shared engine. A revision
 * commits the post's `content`; a question or advice exchange only records the
 * turn. The prompt holds the post rule (no substance the applicant did not
 * supply); see profile-post.ts.
 */

import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { posts } from '#lib/server/db/schema.ts';
import {
	applicantMessage,
	createEntityFollowup,
	EmptyStepError,
	type FollowupMode,
	type FollowupResult
} from './entity-followup';
import type { TextLeft } from './replace-turn';
import type { GenerationContextOption } from './generation-context';
import { buildConversationMessages } from './conversation-messages';
import {
	POST_VERSIONS,
	ensureBaselineVersion,
	reviewedContent,
	recordVersion
} from './entity-versions';
import { POST_PROFILE_FIELDS } from './profile-post';
import { buildPostContext } from './text-about';
import { readPostSubject } from '#lib/server/posts/subject.ts';

/** Parse a structured `{ text, feedback }` response. Non-JSON is a reply, never a post. */
function parsePostResponse(response: string | null): {
	text: string | null;
	feedback: string | null;
} {
	if (!response) return { text: null, feedback: null };
	try {
		const parsed = JSON.parse(response);
		return {
			text: typeof parsed.text === 'string' && parsed.text.trim() ? parsed.text : null,
			feedback: typeof parsed.feedback === 'string' ? parsed.feedback : null
		};
	} catch {
		return { text: null, feedback: response };
	}
}

export async function createProfilePostFollowup(
	postId: number,
	followupRequest: string,
	includeOriginalContext?: boolean,
	updateContent?: boolean,
	mode?: FollowupMode,
	/** The text on the row, when this turn replaces the one that wrote it (`writeInPlaceOf`). */
	left: TextLeft = {}
): Promise<FollowupResult> {
	const message = applicantMessage(followupRequest, mode);
	let promptType: string | undefined;
	let extraVariables: Record<string, unknown> | undefined;
	let context: GenerationContextOption | undefined;
	let historyMessages: Awaited<ReturnType<typeof buildConversationMessages>> = [];

	if (mode === 'review' || updateContent) {
		const post = await db.query.posts.findFirst({ where: eq(posts.id, postId) });
		if (post) {
			const inUse = post.content?.trim() || null;
			if (!left.leftByAi) await ensureBaselineVersion(POST_VERSIONS, postId, inUse);
			// A review is of the newest version, and so is the text written from it; any
			// other change goes on from the text in use, or from what that was before
			// the turn this one replaces.
			const newest = await reviewedContent(POST_VERSIONS, postId, mode);
			const currentContent = newest ?? left.before ?? inUse;
			const subject = await readPostSubject(postId);
			const postContext = buildPostContext({ ...post, subject: subject.label });

			historyMessages = await buildConversationMessages(POST_VERSIONS, postId, {
				noun: 'post',
				currentContent
			});

			extraVariables = {
				postContext,
				currentPost: currentContent || "(The applicant hasn't written anything yet.)"
			};
			promptType = mode === 'review' ? 'review_post' : 'followup_post';

			if (mode !== 'review') {
				context = {
					query: {
						text: [followupRequest, postContext, currentContent].filter(Boolean).join('\n')
					},
					sources: ['projects', 'stories'],
					excludePostId: postId
				};
			}
		}
	}

	return createEntityFollowup({
		entityId: postId,
		entityLabel: 'post',
		entityKind: 'post',
		noAiChatHint: 'Start the conversation about the post first.',
		followupRequest,
		includeOriginalContext,
		promptType,
		customVariables: extraVariables,
		context,
		historyMessages,
		profileDataFields: POST_PROFILE_FIELDS,
		fetchEntity: (id) =>
			db.query.posts
				.findFirst({ where: eq(posts.id, id), columns: { id: true, ai_chat_id: true } })
				.then((r) => r ?? null),
		updateEntity: async (id, aiChatId, aiChatResponse) => {
			await db
				.update(posts)
				.set({ ai_chat_id: aiChatId, ai_chat_response: aiChatResponse })
				.where(eq(posts.id, id));

			if (mode === 'review') {
				let aiFeedback: string | null = null;
				let revised: string | null = null;
				if (aiChatResponse) {
					try {
						const parsed = JSON.parse(aiChatResponse);
						if (typeof parsed.feedback === 'string') aiFeedback = parsed.feedback;
						revised =
							typeof parsed.revisedText === 'string' ? parsed.revisedText.trim() || null : null;
					} catch {
						aiFeedback = aiChatResponse;
					}
				}
				await recordVersion(POST_VERSIONS, {
					entityId: id,
					content: revised,
					source: 'ai_review',
					aiChatId,
					aiFeedback
				});
				return;
			}

			const { text, feedback } = updateContent
				? parsePostResponse(aiChatResponse)
				: { text: null, feedback: aiChatResponse };

			if (updateContent && text) {
				await recordVersion(POST_VERSIONS, {
					entityId: id,
					content: text.trim(),
					source: 'ai_revision',
					aiChatId,
					aiFeedback: feedback,
					userRequest: message
				});
				await db
					.update(posts)
					.set({ content: text.trim(), date_updated: new Date() })
					.where(eq(posts.id, id));
			} else if (feedback || message) {
				await recordVersion(POST_VERSIONS, {
					entityId: id,
					content: null,
					source: 'ai_advice',
					aiChatId,
					aiFeedback: feedback,
					userRequest: message
				});
			} else {
				throw new EmptyStepError();
			}
		}
	});
}
