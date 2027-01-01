/**
 * "Is this job a kind of work they don't want?", asked of TypeSafe's Jev: one
 * posting, one yes/no question per kind, and nothing of the profile. The pure
 * half; job/avoid-work-store.ts sends it and keeps the answers.
 *
 * Apart from the match score (match-decisions.ts) on purpose. That one is held
 * to a golden set, and a question added to it would have to be measured again.
 *
 * The wording is the one that was measured (cloud scripts/golden/avoid-work,
 * 2026-12-31): 52 of 53 yeses right and 52 of 61 found at AVOID_WORK_CUTOFF. A
 * plainer question took offensive security for Defence, and never saw a job
 * offered through a recruiter. Change it only with a new run.
 */
import { createHash } from 'node:crypto';
import type { SystemOneRequest, SystemOneResponse } from '#lib/server/llm/typesafe.ts';

/** Pinned, as MATCH_SCORE_MODEL is: the cutoff was read off this version's answers. */
export const AVOID_WORK_MODEL = 'jev-1.13.0';

/**
 * How much of each text is sent. Few postings are longer, and someone who adds a
 * job by hand can make its text as long as they like while the house pays.
 */
export const AVOID_WORK_DESCRIPTION_CUT = 6_000;

export interface AvoidWorkPosting {
	title: string | null;
	company: string | null;
	description: string | null;
	company_description: string | null;
}

export function avoidWorkQuestion(kind: string): string {
	return (
		`Is this a job in "${kind}"? Yes when the work itself is that, when that is the main ` +
		`business of the company, or when the job is offered through a company of that kind. No ` +
		`when it is only mentioned, is one of many industries the company serves, or when the ` +
		`company makes software for people who do that work.`
	);
}

/** The request for one job. Keyed by place, since a kind is free text. */
export function avoidWorkRequest(
	posting: AvoidWorkPosting,
	kinds: readonly string[]
): SystemOneRequest {
	const { title, company, description, company_description } = posting;
	const start = (text: string | null) => text?.slice(0, AVOID_WORK_DESCRIPTION_CUT) ?? null;
	return {
		model: AVOID_WORK_MODEL,
		state: {
			job: {
				title,
				company,
				description: start(description),
				company_description: start(company_description)
			}
		},
		questions: Object.fromEntries(
			kinds.map((kind, i) => [`q${i}`, { type: 'noul', instructions: avoidWorkQuestion(kind) }])
		)
	};
}

/** The probability per kind. Throws on a kind left unanswered. */
export function avoidWorkProbabilities(
	response: SystemOneResponse,
	kinds: readonly string[]
): Record<string, number> {
	return Object.fromEntries(
		kinds.map((kind, i) => {
			const p = response.answers[`q${i}`]?.noul;
			if (typeof p !== 'number') throw new Error(`Jev returned no answer for "${kind}"`);
			return [kind, p];
		})
	);
}

/** Which version of the question an answer came from: the model, the words and the cut. */
export const AVOID_WORK_FINGERPRINT = createHash('sha256')
	.update(
		JSON.stringify([AVOID_WORK_MODEL, avoidWorkQuestion('{kind}'), AVOID_WORK_DESCRIPTION_CUT])
	)
	.digest('hex')
	.slice(0, 16);
