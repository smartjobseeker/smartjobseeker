/**
 * "Work you don't want": the kinds of work someone named in Job Preferences,
 * each a word or two ("Defence", "Sales"), and what is known of a job about
 * them. A job that is one of them keeps a small share of its score
 * (`avoidedWorkPart` in preference-fit.ts); it is never hidden for it.
 *
 * Whether a job is one is asked of Jev, a kind at a time
 * (server/ai-chat/avoid-work-decisions.ts), and kept on the match.
 */

/** The most kinds one profile may name: each is a question about every job. */
export const MAX_AVOID_WORK = 10;

/** The longest one. A kind of work, not a sentence about it. */
export const MAX_AVOID_WORK_CHARS = 60;

/** Offered while the list is empty. */
export const AVOID_WORK_EXAMPLES = ['Sales', 'Defence', 'Recruitment agencies'];

/**
 * From this probability a job counts as that kind of work. Measured on 113
 * labelled postings (cloud scripts/golden/avoid-work): 98% of the yeses were
 * right there. Under it, wrong ones start to come in.
 */
export const AVOID_WORK_CUTOFF = 0.5;

/** What a match keeps (`job_matches.avoid_work`). */
export interface AvoidWorkAnswers {
	/** Which version of the question was asked, so a new one asks again. */
	asked: string;
	/** Per kind, as the applicant wrote it: how likely the job is that. */
	answers: Record<string, number>;
}

/** Trimmed, no empties, one of each whatever its capitals. The first spelling stays. */
export function cleanAvoidWork(list: readonly string[]): string[] {
	const seen = new Map<string, string>();
	for (const raw of list) {
		const kind = raw.replace(/\s+/g, ' ').trim();
		if (kind && !seen.has(kind.toLowerCase())) seen.set(kind.toLowerCase(), kind);
	}
	return [...seen.values()];
}

/** What is wrong with a cleaned list, or null. */
export function avoidWorkProblem(list: readonly string[]): string | null {
	if (list.length > MAX_AVOID_WORK) return `At most ${MAX_AVOID_WORK} kinds of work.`;
	const long = list.find((kind) => kind.length > MAX_AVOID_WORK_CHARS);
	return long
		? `"${long.slice(0, 30)}…" is too long. Use a word or two, at most ${MAX_AVOID_WORK_CHARS} characters.`
		: null;
}
