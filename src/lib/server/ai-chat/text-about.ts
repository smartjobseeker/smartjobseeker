/**
 * What a text on the profile is about, as the prompts that write it say it: a
 * story, a cheat sheet or a post. Used by each text's own editor
 * (profile-story.ts and its two neighbours) and by the assistant with the text
 * open beside it (open-text.ts). All pure.
 */
import { isUnnamed } from '#lib/server/texts/unnamed.ts';

/**
 * A human-readable brief of what this story is about, injected as
 * `${storyContext}`. Blank title → tell the model to pick the most compelling
 * story from the profile itself.
 */
export function buildStoryContext(
	title: string | null,
	category: string | null,
	/** What the story is about, from storySubjectLine: its role, and its subject's related links. */
	subject?: string | null
): string {
	const lines: string[] = [];
	if (title?.trim()) lines.push(`Working title: ${title.trim()}`);
	if (category?.trim()) {
		lines.push(`Theme / category: ${category.trim().replace(/_/g, ' ')}`);
	}
	if (subject?.trim()) lines.push(subject.trim());
	if (lines.length === 0) {
		return "The applicant hasn't named this story yet — choose the single most compelling story from their real experience for a behavioural interview.";
	}
	return lines.join('\n');
}

/**
 * A human-readable brief of what this sheet is about, injected as
 * `${sheetContext}`. Blank title → tell the model to infer a useful topic from
 * the profile itself and suggest a title.
 */
export function buildSheetContext(title: string | null): string {
	if (title?.trim() && !isUnnamed(title)) {
		return `Topic / title: ${title.trim()}`;
	}
	return "The applicant hasn't titled this cheat sheet yet — infer a useful interview-prep reference topic from their profile (their core stack, strengths, likely tough questions) and suggest a title.";
}

/** The brief a prompt gets as `${postContext}`: title, summary, subject. */
export function buildPostContext(post: {
	title: string | null;
	summary: string | null;
	subject: string | null;
}): string {
	const lines: string[] = [];
	if (!isUnnamed(post.title)) lines.push(`Title: ${post.title!.trim()}`);
	else lines.push('Title: (not named yet)');
	if (post.summary?.trim()) lines.push(`Summary: ${post.summary.trim()}`);
	if (post.subject) lines.push(`About: ${post.subject}`);
	return lines.join('\n');
}

/**
 * The applicant's own material, as `${sourceMaterial}`: the draft so far and
 * what the linked story or project says. Says so plainly when there is none,
 * which is the case the prompt must answer with questions.
 */
export function buildSourceMaterial(draft: string | null, subjectMaterial: string): string {
	const parts: string[] = [];
	if (draft?.trim()) parts.push(`### Their draft so far\n\n${draft.trim()}`);
	if (subjectMaterial.trim()) parts.push(subjectMaterial.trim());
	return parts.length
		? parts.join('\n\n')
		: '(None. The applicant has not written a draft or notes, and the post is not linked to a story or project with notes of their own.)';
}
