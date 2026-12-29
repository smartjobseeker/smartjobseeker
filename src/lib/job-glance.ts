/**
 * What the job card on an application's overview shows of a job: enough to
 * remember what it was without opening the job page, which has the rest.
 */

/** How many skill pills the card holds before it says how many are left. */
export const GLANCE_SKILLS = 10;

const strings = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
		: [];

/**
 * The match as far as it says something about fit. One that was filtered out
 * was never scored: its score is 0 and its matched skills are empty because
 * nobody looked, which must not read as "you have none of these".
 */
export function scoredMatch<T extends { score: number; skip_reason: string | null }>(
	match: T | null | undefined
): T | null {
	return match && match.skip_reason == null && match.score > 0 ? match : null;
}

export interface SkillGlance {
	/** Matched ones first, each group in the posting's order. */
	shown: { name: string; matched: boolean }[];
	/** How many more the posting asks for. */
	more: number;
	matched: number;
	total: number;
}

/** The skills a posting requires, and which of them the match found. */
export function skillGlance(
	required: unknown,
	matchedSkills: unknown,
	limit = GLANCE_SKILLS
): SkillGlance {
	const held = new Set(strings(matchedSkills));
	const all = [...new Set(strings(required))].map((name) => ({ name, matched: held.has(name) }));
	const ordered = [...all.filter((s) => s.matched), ...all.filter((s) => !s.matched)];
	return {
		shown: ordered.slice(0, limit),
		more: Math.max(0, ordered.length - limit),
		matched: all.filter((s) => s.matched).length,
		total: all.length
	};
}

/**
 * Whether only the job's name and link were saved: no text to read again
 * later, and nothing to match on. The card then asks for the posting.
 */
export function lacksPosting(job: {
	job_description: string | null;
	skills_required: unknown;
}): boolean {
	return !job.job_description?.trim() && strings(job.skills_required).length === 0;
}

/** The site a link goes to, "example.com", or the link itself when it has none. */
export function linkSite(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '') || url;
	} catch {
		return url;
	}
}
