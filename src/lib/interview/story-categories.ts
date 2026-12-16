/**
 * The categories the story editor offers. Stored as the value; a story imported
 * or written by a connected app may carry any other text, which shows as-is.
 */
export const STORY_CATEGORIES = [
	{ value: 'leadership', label: 'Leadership' },
	{ value: 'problem_solving', label: 'Problem Solving' },
	{ value: 'teamwork', label: 'Teamwork' },
	{ value: 'technical', label: 'Technical Challenge' },
	{ value: 'conflict', label: 'Conflict Resolution' },
	{ value: 'innovation', label: 'Innovation' },
	{ value: 'failure', label: 'Learning from Failure' },
	{ value: 'achievement', label: 'Achievement' }
] as const;

/** A category's label, or the stored text when it is not one of ours. */
export function storyCategoryLabel(value: string | null): string {
	if (!value) return '';
	return STORY_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}
