/**
 * The AI editor's first turn on a blog post (sjs-ops planning/BLOG.md).
 *
 * Mirrors profile-cheatsheet.ts, with one rule the other texts do not need:
 * a post is public writing in the applicant's name, so the model drafts only
 * from material the applicant supplied (their draft, the linked story or
 * project notes, their message) and asks for material when there is none.
 * The rule lives in the prompts; this module's part is to hand them that
 * material, labelled as the applicant's, and nothing that could pass for it.
 *
 * `generate` and `auto` both run write_or_advise_post: a post has no
 * "write it from the profile" mode to offer, because that is the post the
 * plan rules out. advice and review are their own prompts.
 */

import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { posts } from '#lib/server/db/schema.ts';
import { createAndGenerateAiChat, instructionsBlock } from './utils';
import { POST_VERSIONS, ensureBaselineVersion, recordVersion } from './entity-versions';
import type { GenerationContextOption } from './generation-context';
import { CORE_PROFILE_FIELDS } from './profile-fields';
import type { ExportedProfileKey } from '#lib/server/profile/export.ts';
import { readPostSubject } from '#lib/server/posts/subject.ts';

/** Profile fields a post is checked against: the career, for names and dates. */
export const POST_PROFILE_FIELDS: ExportedProfileKey[] = [...CORE_PROFILE_FIELDS];

const POST_MODE_TO_PROMPT: Record<string, string> = {
	generate: 'write_or_advise_post',
	auto: 'write_or_advise_post',
	advice: 'advise_post',
	review: 'review_post'
};

/** Titles the "New post" entry point starts a draft with. */
const PLACEHOLDER_TITLES = new Set(['new post', 'untitled', 'untitled post']);
export function isUnnamedPost(title: string | null): boolean {
	const t = title?.trim().toLowerCase();
	return !t || PLACEHOLDER_TITLES.has(t);
}

/** The brief a prompt gets as `${postContext}`: title, summary, subject. Pure. */
export function buildPostContext(post: {
	title: string | null;
	summary: string | null;
	subject: string | null;
}): string {
	const lines: string[] = [];
	if (!isUnnamedPost(post.title)) lines.push(`Title: ${post.title!.trim()}`);
	else lines.push('Title: (not named yet)');
	if (post.summary?.trim()) lines.push(`Summary: ${post.summary.trim()}`);
	if (post.subject) lines.push(`About: ${post.subject}`);
	return lines.join('\n');
}

/**
 * The applicant's own material, as `${sourceMaterial}`: the draft so far and
 * what the linked story or project says. Says so plainly when there is none,
 * which is the case the prompt must answer with questions. Pure.
 */
export function buildSourceMaterial(draft: string | null, subjectMaterial: string): string {
	const parts: string[] = [];
	if (draft?.trim()) parts.push(`### Their draft so far\n\n${draft.trim()}`);
	if (subjectMaterial.trim()) parts.push(subjectMaterial.trim());
	return parts.length
		? parts.join('\n\n')
		: '(None. The applicant has not written a draft or notes, and the post is not linked to a story or project with notes of their own.)';
}

/** The words the post's ranked evidence is retrieved against. */
function relevanceText(parts: (string | null | undefined)[]): string {
	return parts.filter(Boolean).join('\n');
}

export async function generateProfilePost(
	postId: number,
	opts?: { mode?: 'generate' | 'advice' | 'review' | 'auto'; instructions?: string }
): Promise<{ success: boolean; message: string; text?: string }> {
	const mode = opts?.mode ?? 'auto';
	const promptType = POST_MODE_TO_PROMPT[mode];
	const instructions = opts?.instructions?.trim() || null;

	const post = await db.query.posts.findFirst({ where: eq(posts.id, postId) });
	if (!post) return { success: false, message: `Post with ID ${postId} not found` };

	const subject = await readPostSubject(postId);
	const currentContent = post.content?.trim() || null;
	const postContext = buildPostContext({ ...post, subject: subject.label });

	const variables: Record<string, unknown> = { postContext };
	if (mode === 'review') {
		variables.currentPost = currentContent || "(The applicant hasn't written anything yet.)";
	} else {
		variables.sourceMaterial = buildSourceMaterial(currentContent, subject.material);
		variables.additionalContext = instructionsBlock(instructions);
	}

	// Ranked evidence only where the template reads it, as the cheat sheet does.
	let context: GenerationContextOption | undefined;
	if (mode === 'generate' || mode === 'auto') {
		context = {
			query: {
				text: relevanceText([
					isUnnamedPost(post.title) ? null : post.title,
					post.summary,
					subject.label,
					instructions,
					currentContent
				])
			},
			sources: ['projects', 'stories'],
			excludePostId: postId
		};
	}

	let aiChatResult;
	try {
		aiChatResult = await createAndGenerateAiChat(
			post.profile_id,
			promptType,
			variables,
			undefined,
			{
				profileDataFields: POST_PROFILE_FIELDS,
				context,
				traceSession: `post:${postId}`
			}
		);
	} catch (error) {
		const msg = error instanceof Error ? error.message : 'Unknown error';
		return { success: false, message: `Error generating AI chat: ${msg}` };
	}
	if (!aiChatResult.success || !aiChatResult.aiChat) {
		return { success: false, message: aiChatResult.message };
	}
	const aiChat = aiChatResult.aiChat;

	let postText: string | null = null;
	let aiFeedback: string | null = null;
	let suggestedTitle: string | null = null;
	if (mode === 'advice') {
		aiFeedback = aiChat.response;
	} else if (aiChat.response) {
		try {
			const parsed = JSON.parse(aiChat.response);
			if (typeof parsed.feedback === 'string') aiFeedback = parsed.feedback;
			const raw = mode === 'review' ? parsed.revisedText : parsed.text;
			if (typeof raw === 'string' && raw.trim()) postText = raw.trim();
			if (mode !== 'review' && typeof parsed.title === 'string') {
				suggestedTitle = parsed.title.trim().slice(0, 255) || null;
			}
		} catch {
			// A response that is not JSON is read as a reply, never as a post: a
			// post the model was not clearly asked to write must not land as one.
			aiFeedback = aiChat.response;
		}
	}

	try {
		await ensureBaselineVersion(POST_VERSIONS, postId, currentContent);
		const commit = mode !== 'review' && mode !== 'advice' && postText;
		await db
			.update(posts)
			.set({
				ai_chat_id: aiChat.id,
				ai_chat_response: aiChat.response,
				...(commit
					? {
							content: postText,
							date_updated: new Date(),
							...(suggestedTitle && isUnnamedPost(post.title) ? { title: suggestedTitle } : {})
						}
					: {})
			})
			.where(eq(posts.id, postId));

		if (mode === 'review') {
			await recordVersion(POST_VERSIONS, {
				entityId: postId,
				content: postText,
				source: 'ai_review',
				aiChatId: aiChat.id,
				aiFeedback
			});
		} else if (postText && mode !== 'advice') {
			await recordVersion(POST_VERSIONS, {
				entityId: postId,
				content: postText,
				source: 'ai_generation',
				aiChatId: aiChat.id,
				aiFeedback,
				userRequest: instructions
			});
		} else {
			await recordVersion(POST_VERSIONS, {
				entityId: postId,
				content: null,
				source: 'ai_advice',
				aiChatId: aiChat.id,
				aiFeedback,
				userRequest: instructions
			});
		}
	} catch (error) {
		const msg = error instanceof Error ? error.message : 'Unknown error';
		return { success: false, message: `Error updating post: ${msg}` };
	}

	return {
		success: true,
		message: `Post ${mode} completed for post ID ${postId}`,
		text: postText ?? undefined
	};
}
