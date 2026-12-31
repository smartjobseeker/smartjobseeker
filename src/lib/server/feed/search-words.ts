/**
 * The words of a feed search, with the other ways to write them.
 *
 * Every word used to be needed as typed, so "frontend developer" missed the
 * "Frontend Engineer": 20 of the 30 open jobs with "frontend" in their title,
 * on the four job boards with a feed (2026-12-31).
 *
 * Another spelling counts only in the title. In the text of a posting
 * "engineer" and "front end" stand in half of all tech jobs.
 */

/** Words that mean the same in a job title. Two words are written with a space. */
const SAME: readonly (readonly string[])[] = [
	['developer', 'engineer', 'programmer', 'developers', 'engineers', 'programmers'],
	['frontend', 'front end'],
	['backend', 'back end'],
	['fullstack', 'full stack'],
	['senior', 'sr'],
	['junior', 'jr'],
	['ux', 'user experience'],
	['qa', 'quality assurance'],
	['hr', 'human resources'],
	['ml', 'machine learning'],
	['ai', 'artificial intelligence']
];

const FORMS = new Map(SAME.flatMap((group) => group.map((form) => [form, group] as const)));

export interface SearchWords {
	/** One `websearch_to_tsquery` input per word: a posting needs all of them. */
	words: string[];
	/** Those of `words` that can be written another way. */
	varied: string[];
}

/** Someone who writes quotes, a minus or "or" says exactly what they want. */
const EXACT = /"|(^|\s)-\S|\sor\s/i;

const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** "Front-end", "front end" and "frontend" are one word. */
function formsOf(word: string): readonly string[] | undefined {
	return FORMS.get(bare(word)) ?? FORMS.get(bare(word).replace(/-/g, ' '));
}

/** Null when there is nothing to add to what was typed. */
export function searchWords(terms: string): SearchWords | null {
	if (EXACT.test(terms)) return null;
	const typed = terms.split(/\s+/).filter((word) => bare(word));
	const words: string[] = [];
	const varied: string[] = [];
	for (let i = 0; i < typed.length; i++) {
		const pair = i + 1 < typed.length ? FORMS.get(`${bare(typed[i])} ${bare(typed[i + 1])}`) : null;
		const forms = pair ?? formsOf(typed[i]);
		if (pair) i++;
		if (!forms) {
			words.push(typed[i]);
			continue;
		}
		const either = forms.map((form) => (form.includes(' ') ? `"${form}"` : form)).join(' or ');
		words.push(either);
		varied.push(either);
	}
	return varied.length ? { words, varied } : null;
}
