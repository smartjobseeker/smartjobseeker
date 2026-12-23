/**
 * Titles that mean "not named yet": none, or the placeholder a New button
 * starts a story, a cheat sheet or a post with. The AI's suggestion may take
 * the place of one of these, and of nothing else.
 */
export const PLACEHOLDER_TITLES = [
	'',
	'untitled',
	'new story',
	'untitled story',
	'new cheat sheet',
	'untitled cheat sheet',
	'new post',
	'untitled post'
];

export function isUnnamed(title: string | null | undefined): boolean {
	return PLACEHOLDER_TITLES.includes(title?.trim().toLowerCase() ?? '');
}
