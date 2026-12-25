/**
 * The user's match preferences, and what a match result holds.
 */
import { dbDirect as db, eq } from '#lib/server/db/index.ts';
import { match_config as matchConfigTable } from '#lib/server/db/schema.ts';
import type { ScoreFactors } from '#lib/server/ai-chat/match-decisions.ts';
import type { Place } from '#lib/data/places.ts';
import type { AdjacentSkill, SkillProvenance } from '#lib/server/job/match-utils.ts';
import type { SkipReason } from '#lib/match-recommendation.ts';
import type { RequirementMiss } from '#lib/job-requirements.ts';

/**
 * Job match config type
 */
export interface JobMatchConfig {
	id: number;
	profile_id: number;
	job_types: string[] | null;
	experience_levels: string[] | null;
	work_location: string[] | null;
	locations: string[] | null;
	places: Place[] | null;
}

/**
 * Coerce a Drizzle timestamp field to a Date.
 *
 * Even though the schema declares `mode: "date"`, types don't resolve across
 * the oss/cloud submodule boundary, so the value can arrive as Date, string,
 * or number depending on the call path. Validates the result so an unparseable
 * value yields null instead of "Invalid Date".
 */
export function toDateOrNull(value: unknown): Date | null {
	if (value == null) return null;
	if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
	if (typeof value === 'string' || typeof value === 'number') {
		const d = new Date(value);
		return isNaN(d.getTime()) ? null : d;
	}
	return null;
}

/**
 * Match result from LLM scoring
 */
export interface MatchResult {
	profileId: number;
	jobId: number;
	score: number;
	/**
	 * The summary, strengths and gaps: null when Jev scored the job, which writes
	 * no text. They are written when someone opens the job (oss
	 * ai-chat/match-explanation.ts).
	 */
	match_summary: string | null;
	skill_match_percentage: number;
	matched_skills: string[];
	/**
	 * One entry per `matched_skills` entry, saying HOW it matched. Same order is
	 * not guaranteed and should not be relied on; join on `skill`.
	 */
	matched_skill_details: SkillProvenance[];
	/**
	 * Gaps one `related` hop from something the applicant holds. NOT matches —
	 * these skills are absent from `matched_skills` and cost the same score.
	 */
	adjacent_skills: AdjacentSkill[];
	strengths: string[] | null;
	gaps: string[] | null;
	/** How Jev judged the job, factor by factor, when Jev scored it. */
	score_factors?: ScoreFactors | null;
	/**
	 * Why the job was never scored, or null when it was. The recommendation word
	 * is not part of a result: it is read off `score` wherever it is shown.
	 */
	skip_reason: SkipReason | null;
	/**
	 * The preferences a hand-added job misses (`preferenceMisses`), stored so
	 * the job page can say so next to the score. Null for any other job, and
	 * for one that misses none.
	 */
	preference_misses?: string[] | null;
	/**
	 * The posting's formal requirements the profile does not show it meets
	 * (oss lib/job-requirements.ts). Null when the posting's requirements could
	 * not be read; a hard miss caps `score`.
	 */
	requirement_misses?: RequirementMiss[] | null;
	/** `score` before a hard miss capped it. */
	score_uncapped?: number | null;
	jobDateUpdated: Date | null;
	llmPrompt: string;
	ai_chat_scoring: number | null;
}

/**
 * Get matching config for a profile
 * @param profileId - Profile ID
 * @returns Matching config or null if not found
 */
export async function getMatchingConfig(profileId: number): Promise<JobMatchConfig | null> {
	const config = await db.query.match_config.findFirst({
		where: eq(matchConfigTable.profile_id, profileId)
	});

	if (!config) {
		return null;
	}

	return {
		id: config.id,
		profile_id: config.profile_id,
		job_types: config.job_types as string[] | null,
		experience_levels: config.experience_levels as string[] | null,
		work_location: config.work_location as string[] | null,
		locations: config.locations as string[] | null,
		places: (config.places as Place[] | null) ?? null
	};
}
