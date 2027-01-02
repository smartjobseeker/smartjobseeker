/**
 * Reads and writes match rows.
 */
import { and, dbDirect as db, eq } from '#lib/server/db/index.ts';
import { job_match_history, job_matches } from '#lib/server/db/schema.ts';
import { refreshPayFitQuietly } from '#lib/server/salary/pay-fit-store.ts';
import { judgeAvoidedWorkQuietly } from '#lib/server/job/avoid-work-store.ts';
import type { ImportSource, Jobs as jobs } from '#lib/server/db/schema.ts';
import { type MatchResult, toDateOrNull } from './config.js';

/**
 * Build a MatchResult for a job that failed eligibility checks.
 * Score is 0, gaps contain the failure reasons.
 */
export function createIneligibleMatch(
	profileId: number,
	job: jobs,
	failureReasons: string[]
): MatchResult {
	return {
		profileId,
		jobId: job.id,
		score: 0,
		match_summary: 'Does not meet basic matching criteria',
		skill_match_percentage: 0,
		matched_skills: [],
		matched_skill_details: [],
		adjacent_skills: [],
		strengths: [],
		gaps: failureReasons,
		skip_reason: 'ineligible',
		jobDateUpdated: toDateOrNull(job.date_updated),
		llmPrompt: '',
		ai_chat_scoring: null
	};
}

/**
 * What is stored for a pair right now, as far as "does it still want a
 * scoring" goes. Read after taking the pair's claim (match-claim.ts), since
 * the other scorer may have written the row in between.
 */
export async function readStoredMatch(profileId: number, jobId: number) {
	return db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, profileId), eq(job_matches.job_id, jobId)),
		columns: { score: true, skip_reason: true, rescore_requested_at: true }
	});
}

/**
 * Whether the house pays for this scoring: the first one of a job it found for
 * the profile itself. The match queue hears it from whoever adds the job
 * (`houseCharge`). The loop asks here, because fifty jobs come in faster than the
 * queue scores them and it gets to some of them first. A re-score is charged as
 * any other.
 */
export function housePays(source: ImportSource | null, stored: object | undefined): boolean {
	return source === 'corpus' && !stored;
}

/**
 * Create or update job match record
 * @param match - Match result to save
 * @returns Object with match ID and whether it was created or updated
 */
export async function upsertJobMatch(
	match: MatchResult
): Promise<{ id: number; created: boolean }> {
	// Check if match exists
	const existing = await db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, match.profileId), eq(job_matches.job_id, match.jobId))
	});

	const currentDate = new Date();

	const matchData = {
		score: match.score,
		match_summary: match.match_summary,
		skill_match_percentage: match.skill_match_percentage,
		matched_skills: match.matched_skills,
		matched_skill_details: match.matched_skill_details,
		adjacent_skills: match.adjacent_skills,
		strengths: match.strengths,
		gaps: match.gaps,
		score_factors: match.score_factors ?? null,
		skip_reason: match.skip_reason,
		preference_misses: match.preference_misses ?? null,
		requirement_misses: match.requirement_misses ?? null,
		score_uncapped: match.score_uncapped ?? null,
		// The posting may be another than the one asked about.
		avoid_work: null,
		job_date_updated_when_matched: match.jobDateUpdated || currentDate,
		profile_id: match.profileId,
		date_updated: currentDate,
		llm_prompt: match.llmPrompt,
		ai_chat_scoring: match.ai_chat_scoring,
		// Fulfils any pending re-score request; without this the matcher would
		// pick the row up again on the very next cycle and loop forever.
		rescore_requested_at: null
	};

	if (existing) {
		// Update existing match
		const [_updated] = await db
			.update(job_matches)
			.set(matchData)
			.where(eq(job_matches.id, existing.id))
			.returning();

		// Log match history
		const [_hist] = await db
			.insert(job_match_history)
			.values({
				job_id: match.jobId,
				profile_id: match.profileId,
				score: match.score,
				skill_match_percentage: match.skill_match_percentage,
				skip_reason: match.skip_reason,
				match_summary: match.match_summary
			})
			.returning();

		// A re-score usually follows a changed job, and its pay may have changed too.
		await judgeAvoidedWorkQuietly(existing.id);
		await refreshPayFitQuietly({ matchIds: [existing.id] }, 'a re-score');
		return { id: existing.id, created: false };
	} else {
		// Create new match. The pair is unique (job_matches_profile_id_job_id_key),
		// and the scorers take a claim before they get here (match-claim.ts), so
		// a row appearing between the read above and this insert means a claim
		// was lost. The later scoring then replaces the earlier one, as it would
		// have had it found the row.
		const [newMatch] = await db
			.insert(job_matches)
			.values({
				...matchData,
				job_id: match.jobId,
				date_created: currentDate
			})
			.onConflictDoUpdate({
				target: [job_matches.profile_id, job_matches.job_id],
				set: matchData
			})
			.returning();

		// Log match history
		const [_hist] = await db
			.insert(job_match_history)
			.values({
				job_id: match.jobId,
				profile_id: match.profileId,
				score: match.score,
				skill_match_percentage: match.skill_match_percentage,
				skip_reason: match.skip_reason,
				match_summary: match.match_summary
			})
			.returning();

		// Now rather than at the worker's next full run, or the digest that goes
		// out before then would not know this job pays below the ask.
		await judgeAvoidedWorkQuietly(newMatch.id);
		await refreshPayFitQuietly({ matchIds: [newMatch.id] }, 'a new match');
		return { id: newMatch.id, created: true };
	}
}
