/**
 * Matching a job with a profile, and choosing what goes on the resume for it.
 */
import { z } from 'zod';

/**
 * Schema for score_job_match prompt
 * Evaluates how well a job matches a candidate's profile
 */
export const scoreJobMatchSchema = z.object({
	/**
	 * Deliberately NOT `.int()`. gpt-oss answers a "0-100" percentage with a
	 * fraction whenever the arithmetic produces one — `62.5` for 5 of 8 skills —
	 * and an int constraint turns that into a Zod failure that discards the
	 * *whole* match: the job goes unscored rather than scored 62.5. That was
	 * ~10-14 lost scores a day on preview (GlitchTip 12777, 463 events since
	 * May) for a value neither field needs to be an integer to produce.
	 *
	 * Rounding happens downstream either way, so nothing gains from rejecting
	 * here: `score` is blended and `Math.round`ed in `calculateMatch`, and the
	 * model's `skill_match_percentage` is discarded outright in favour of a
	 * count computed from the validated skill matches. The bounds stay — those
	 * catch a model answering on the wrong scale, which is a real error.
	 */
	score: z.number().min(0).max(100).describe('Overall match score'),
	summary: z
		.string()
		.describe(
			'One concise sentence (max 100 chars) summarizing why this job matches the candidate'
		),
	skill_match_percentage: z
		.number()
		.min(0)
		.max(100)
		.describe('Percentage of required skills the candidate has'),
	matched_skills: z
		.array(z.string())
		.default([])
		.describe(
			'EXACT skill names from job.skills_required or job.skills_preferred that the candidate has. Copy strings verbatim - do not paraphrase.'
		),
	strengths: z
		.array(z.string())
		.min(0)
		.max(10)
		.describe('Top 3-5 reasons why this is a good match'),
	gaps: z
		.array(z.string())
		.min(0)
		.max(10)
		.describe("Areas where candidate doesn't meet requirements")
});

/**
 * Schema for explain_job_match: the text a match Jev scored is shown with,
 * written when the job is opened (ai-chat/match-explanation.ts). The same three
 * fields score_job_match writes, without the score it no longer decides.
 */
export const explainJobMatchSchema = z.object({
	summary: z
		.string()
		.describe('One or two sentences: why this job scored what it did for this candidate'),
	strengths: z
		.array(z.string())
		.max(10)
		.describe('Up to 5 reasons this job suits the candidate, most important first'),
	gaps: z
		.array(z.string())
		.max(10)
		.describe("Areas where the candidate doesn't fully meet the requirements, most important first")
});

/**
 * Schema for tailor_resume_selection prompt
 *
 * The model reviews a shortlist the deterministic layers already produced and
 * says which entries it would drop, keep, or mark essential (must) for this
 * job. Deliberately loose — `ref` and `action` are plain strings, validated in
 * code against the shortlist — because a strict enum here buys nothing (an
 * unknown ref is dropped either way) and costs a retry loop when the model
 * answers with a near-miss. Same lesson as the capability proposals: a flat
 * LIST of decisions survives round trips that an object with optional keys
 * does not.
 */
export const tailorResumeSelectionSchema = z.object({
	decisions: z
		.array(
			z
				.object({
					ref: z.string().describe('The exact ref string from the shortlist, e.g. "bullet:412".'),
					action: z.string().describe('One of "must", "keep" or "drop".'),
					reason: z.string().describe('One short sentence, addressed to the applicant, saying why.')
				})
				.passthrough()
		)
		.describe('One entry per shortlist item you want to change or confirm.')
});

/**
 * Schema for extract_matched_skills prompt
 * Extracts which job skills the candidate has via semantic matching
 * Returns job skill strings (not candidate skill names) that the candidate matches
 */
export const extractMatchedSkillsSchema = z.object({
	matched_skills: z
		.array(z.string())
		.describe(
			'Job skills from the provided list that the candidate possesses (exact job skill strings).'
		)
});

/** Schema for suggest_job_titles: the titles a person's work is advertised under. */
export const suggestJobTitlesSchema = z.object({
	english: z.array(z.string()).describe('Job titles in English, most common first'),
	// Left out altogether about one time in six when only English is asked for.
	local: z
		.array(z.string())
		.default([])
		.describe('Job titles in the other languages asked for; empty when there are none')
});
