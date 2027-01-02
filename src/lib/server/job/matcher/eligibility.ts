/**
 * Which jobs are worth scoring for a profile, and why the others are not.
 */
import { queryRawDirect as queryRaw, sql, sqlJoin } from '#lib/server/db/index.ts';
import { OWN_IMPORTS_ONLY } from '#lib/server/jobs/job-access.ts';
import { buildEligibilityFilter, skillGateApplies } from '#lib/server/job/eligibility.ts';
import { findExactSkillMatches } from '../matcher-utils.ts';
import {
	preferenceChecks,
	type PreferenceCheck,
	type PreferenceFields
} from '../preference-checks.ts';
import type { ImportSource, Jobs as jobs } from '#lib/server/db/schema.ts';
import type { JobMatchConfig } from './config.js';

/**
 * How the profile came to hold this job: `manual` when the applicant added it
 * by hand, `task` or `corpus` for an import, null when it did not import it at
 * all (it applied to it, or staff are scoring it for themselves).
 *
 * One row lookup on `job_importers_profile_job_idx`. Kept here rather than at
 * the call sites so the two `checkEligibility` callers cannot drift on what
 * "own import" and "added by hand" mean.
 */
export async function importSource(profileId: number, jobId: number): Promise<ImportSource | null> {
	const rows = await queryRaw<{ source: ImportSource }>(sql`
    SELECT source FROM job_importers
    WHERE profile_id = ${profileId} AND job_id = ${jobId}
    LIMIT 1
  `);
	return rows[0]?.source ?? null;
}

const MISS_SENTENCES: Record<PreferenceCheck['key'], (offers: string) => string> = {
	work_mode: (offers) => `Work location mismatch: job offers ${offers}`,
	job_type: (offers) => `Job type mismatch: job is ${offers}`,
	level: (offers) => `Experience level mismatch: job is ${offers}`
};

/**
 * The applicant's preferences this job falls outside of, one sentence each,
 * empty when it fits.
 *
 * `checkEligibility` refuses a job for these unless the applicant added it by
 * hand; `scoreMatch` stores them for a hand-added job it scored anyway.
 */
export function preferenceMisses(job: PreferenceFields, config: JobMatchConfig): string[] {
	return preferenceChecks(job, config)
		.filter((c) => c.misses)
		.map(
			(c) =>
				`${MISS_SENTENCES[c.key](c.offers.join(', '))} but your preferences are ${c.wants.join(', ')}`
		);
}

/**
 * Check if a specific job passes the eligibility filters.
 * Returns null if eligible, or an array of failure reasons if not.
 *
 * NOTE: This is the in-memory counterpart of buildEligibilityFilter() in
 * oss/src/lib/server/job/eligibility.ts. If you add a filter here,
 * add it there too (and vice versa).
 */
export function checkEligibility(
	job: jobs,
	config: JobMatchConfig,
	profileSkills: string[],
	/**
	 * True when the applicant imported this job themselves. Exempts it from the
	 * skill-overlap check — see that check for why. Defaults false, which is the
	 * old behaviour, so a caller that does not know stays strict.
	 */
	ownImported = false,
	/**
	 * True when the applicant added this job by hand (`job_importers.source`
	 * is `manual`). Exempts it from the preference checks as well: they chose
	 * it knowing what it was, so it is scored and `scoreMatch` notes the misses.
	 * The SQL twin's `handAddedEscape` is the same rule.
	 */
	addedByHand = false
): string[] | null {
	const failures: string[] = [];

	// Parse JSON arrays from job (they can be null, JSON null, or actual arrays)
	const jobSkillsRequired = Array.isArray(job.skills_required)
		? (job.skills_required as string[])
		: [];
	const jobSkillsPreferred = Array.isArray(job.skills_preferred)
		? (job.skills_preferred as string[])
		: [];

	// Minimum data check: job must have a description or at least one skill
	const hasDescription = !!job.job_description?.trim();
	const hasAnySkills = jobSkillsRequired.length > 0 || jobSkillsPreferred.length > 0;
	if (!hasDescription && !hasAnySkills) {
		failures.push('Insufficient job data: no job description and no skills listed');
	}

	// The applicant's preferences: work arrangement, employment type and
	// experience level. Not for a job they added by hand.
	if (!addedByHand) failures.push(...preferenceMisses(job, config));

	// Skills overlap check (need at least one match in required OR preferred).
	//
	// Two exemptions, and both exist because this comparison is exact string
	// equality — `findExactSkillMatches` normalizes case and punctuation and
	// stops there. No ontology traversal, no LLM, no synonyms. Zero overlap
	// means "these lists share no literal string", which is a weaker claim than
	// "this job is irrelevant" and is routinely false for anyone whose field the
	// vocabulary does not cover.
	//
	// 1. `ownImported` — the applicant ran the search and imported this job, so
	//    relevance is already evidenced by something better than a string
	//    compare. Measured on preview 2026-08-31: every one of profile 58's 25
	//    pre-LLM rejections that had no other reason was her own import, and the
	//    jobs behind them were things like "Sustainable Solutions Officer" for a
	//    profile whose skills include "Sustainable Trade".
	// 2. Both lists empty — no skill data to judge on at all.
	//
	// The gate was kept for "community" jobs, a pool of thousands of postings
	// nobody asked for. That setting is gone since 2026-12-12 and the cycle
	// scores own imports only (oss jobs/job-access.ts), so the gate now fires
	// only for a job queued for a profile that did not import it, which is
	// what staff re-scoring one for themselves does.
	//
	// 2 is `skillGateApplies`, imported rather than restated. This function used
	// to decide it locally and reached the opposite answer from the SQL twin for
	// 47% of the corpus, so the same job scored or not depending on whether it
	// arrived through the import queue or the background cycle. The rule and the
	// measurement behind it live in eligibility.ts.
	const allJobSkills = [...jobSkillsRequired, ...jobSkillsPreferred];

	if (skillGateApplies(jobSkillsRequired, jobSkillsPreferred) && !ownImported) {
		const exactMatches = findExactSkillMatches(profileSkills, allJobSkills);

		if (exactMatches.length === 0) {
			const requiredStr = jobSkillsRequired.length > 0 ? jobSkillsRequired.join(', ') : '(none)';
			const preferredStr = jobSkillsPreferred.length > 0 ? jobSkillsPreferred.join(', ') : '(none)';
			failures.push(
				`No skill overlap: job requires ${requiredStr}${
					jobSkillsPreferred.length > 0 ? ` and prefers ${preferredStr}` : ''
				} — none match your profile skills`
			);
		}
	}

	return failures.length > 0 ? failures : null;
}

/**
 * Filter jobs that meet basic matching requirements
 * Uses PostgreSQL JSON operators for efficient filtering
 * Only among the jobs the profile imported: this is `npm run match:jobs`,
 * which used to offer a profile every eligible job in the table, other
 * people's imports included (oss jobs/job-access.ts).
 * @param profileId - The profile the jobs are scored for
 * @param config - User's matching config
 * @param profileSkills - User's technical skills
 * @param jobIds - Optional array of specific job IDs to filter
 * @returns Array of eligible jobs
 */
export async function filterEligibleJobs(
	profileId: number,
	config: JobMatchConfig,
	profileSkills: string[],
	jobIds?: number[]
): Promise<jobs[]> {
	const eligibilityFilter = buildEligibilityFilter(config, profileSkills, profileId);

	// Not `ANY(${jobIds})`: drizzle renders an array as a parenthesised list of
	// parameters, so that reached Postgres as `ANY(($1))` and failed on every call.
	const jobIdFilter =
		jobIds && jobIds.length > 0 ? sql`AND j.id = ANY(ARRAY[${sqlJoin(jobIds)}]::int[])` : sql``;

	return queryRaw<jobs>(sql`
    SELECT j.* FROM jobs j
    WHERE j.status != 'archived'
    ${jobIdFilter}
    AND EXISTS (
      SELECT 1 FROM job_importers ji WHERE ji.job_id = j.id AND ji.profile_id = ${profileId}
    )
    AND ${eligibilityFilter}
  `);
}

/**
 * The preferences a job the applicant added by hand misses, for the score to
 * carry; null for any other job, and for one that misses none. Only a
 * hand-added job gets past the preference checks, so for any other job this
 * would be empty anyway, except where the SQL filter and `preferenceMisses`
 * read a value differently. Asking the importer row keeps that edge from
 * putting a note on an imported job.
 */
export async function handAddedPreferenceMisses(
	profileId: number,
	job: jobs,
	config: JobMatchConfig
): Promise<string[] | null> {
	if ((await importSource(profileId, job.id)) !== 'manual') return null;
	const misses = preferenceMisses(job, config);
	return misses.length > 0 ? misses : null;
}

/**
 * Get jobs that need matching (no existing match for this profile)
 * Uses an efficient LEFT JOIN query to find unmatched jobs
 * @param profileId - Profile ID to check matches for
 * @param config - User's matching config for filtering
 * @param profileSkills - User's technical skills for filtering
 * @param limit - Maximum number of jobs to return
 * @param excludeJobIds - Jobs to leave out of this batch. The matcher passes
 *   the ones it has already failed on repeatedly: a failed score writes no
 *   row, so without this they come back at the head of every batch and crowd
 *   out the jobs behind them. Excluded here rather than filtered afterwards so
 *   the batch is still full.
 * @returns Array of unmatched eligible jobs
 */
export async function getUnmatchedJobs(
	profileId: number,
	config: JobMatchConfig,
	profileSkills: string[],
	limit: number = 50,
	excludeJobIds: number[] = [],
	/** Only what the house pays to score (`housePays` in store.ts), for an account with nothing left. */
	{ onTheHouse = false }: { onTheHouse?: boolean } = {}
): Promise<jobs[]> {
	const eligibilityFilter = buildEligibilityFilter(config, profileSkills, profileId);

	// One placeholder per id, not `!= ALL(${array})` — drizzle interpolates a JS
	// array as a placeholder list rather than a Postgres array literal, so the
	// operator sees a record and Postgres rejects it. Same reason as `inList` in
	// oss job/skill-ontology.ts.
	const exclusionFilter =
		excludeJobIds.length > 0
			? sql`AND j.id NOT IN (${sql.join(
					excludeJobIds.map((id) => sql`${id}`),
					sql`, `
				)})`
			: sql``;

	// Only the profile's own imports (OWN_IMPORTS_ONLY below): a posting another
	// profile's browser read, or a job someone typed in, is scored only for the
	// profiles that hold it. See oss jobs/job-access.ts.

	return queryRaw<jobs>(sql`
    SELECT j.* FROM jobs j
    LEFT JOIN job_matches jm ON j.id = jm.job_id AND jm.profile_id = ${profileId}
    LEFT JOIN job_importers ji ON j.id = ji.job_id AND ji.profile_id = ${profileId}
    WHERE (jm.id IS NULL OR jm.rescore_requested_at IS NOT NULL)
    AND j.status != 'archived'
    AND ${eligibilityFilter}
    ${OWN_IMPORTS_ONLY}
    ${exclusionFilter}
    ${onTheHouse ? sql`AND ji.source = 'corpus' AND jm.id IS NULL` : sql``}
    ORDER BY j.date_created DESC
    LIMIT ${limit}
  `);
}

/**
 * Get unmatched jobs that FAIL the eligibility filter.
 * These are jobs that exist but don't meet the basic criteria (wrong work location,
 * wrong job type, no skill overlap, or insufficient data).
 * We label them as non-matches (score 0) so the user sees why they were excluded.
 */
export async function getIneligibleUnmatchedJobs(
	profileId: number,
	config: JobMatchConfig,
	profileSkills: string[],
	limit: number = 50
): Promise<jobs[]> {
	const eligibilityFilter = buildEligibilityFilter(config, profileSkills, profileId);

	return queryRaw<jobs>(sql`
    SELECT j.* FROM jobs j
    LEFT JOIN job_matches jm ON j.id = jm.job_id AND jm.profile_id = ${profileId}
    LEFT JOIN job_importers ji ON j.id = ji.job_id AND ji.profile_id = ${profileId}
    WHERE (jm.id IS NULL OR jm.rescore_requested_at IS NOT NULL)
    AND j.status != 'archived'
    AND NOT (${eligibilityFilter})
    ${OWN_IMPORTS_ONLY}
    ORDER BY j.date_created DESC
    LIMIT ${limit}
  `);
}
