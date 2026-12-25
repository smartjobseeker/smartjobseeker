/**
 * Which jobs are worth scoring for a profile, and why the others are not.
 */
import { queryRawDirect as queryRaw, sql, sqlJoin } from '#lib/server/db/index.ts';
import { OWN_IMPORTS_ONLY } from '#lib/server/jobs/job-access.ts';
import { buildEligibilityFilter, skillGateApplies } from '#lib/server/job/eligibility.ts';
import { findExactSkillMatches, hasArrayOverlap } from '../matcher-utils.ts';
import {
	buildNormalizeMap,
	getPatterns,
	JOB_TYPES,
	WORK_LOCATIONS
} from '#lib/data/job-taxonomy.ts';
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import type { ImportSource, Jobs as jobs } from '#lib/server/db/schema.ts';
import type { JobMatchConfig } from './config.js';

// Taxonomy-derived lookup maps (built once at module load)
const workLocationMap = buildNormalizeMap(WORK_LOCATIONS);
const workLocationPatterns = getPatterns(WORK_LOCATIONS);
const jobTypeMap = buildNormalizeMap(JOB_TYPES);
const jobTypePatterns = getPatterns(JOB_TYPES);

/**
 * Normalize scraped work location strings to canonical values.
 * Aliases and patterns are defined in job-taxonomy.ts.
 */
function normalizeWorkLocation(loc: string): string {
	const t = loc.toLowerCase().trim();

	// Compound values like "On-site, Remote" or "On-site, Hybrid, Remote"
	// Split and return the most flexible option: remote > hybrid > onsite
	if (t.includes(',')) {
		const parts = t.split(',').map((p) => normalizeWorkLocation(p.trim()));
		if (parts.includes('remote')) return 'remote';
		if (parts.includes('hybrid')) return 'hybrid';
		if (parts.includes('onsite')) return 'onsite';
		return parts[0];
	}

	// Exact alias match
	const exact = workLocationMap.get(t);
	if (exact) return exact;

	// Pattern match (includes/startsWith)
	for (const p of workLocationPatterns) {
		if (p.mode === 'includes' && t.includes(p.pattern)) return p.canonical;
		if (p.mode === 'startsWith' && t.startsWith(p.pattern)) return p.canonical;
	}

	return loc;
}

/**
 * Normalize scraped job type strings to canonical values.
 * Aliases and patterns are defined in job-taxonomy.ts.
 */
function normalizeJobType(type: string): string {
	const t = type.toLowerCase().trim();

	// Exact alias match
	const exact = jobTypeMap.get(t);
	if (exact) return exact;

	// Pattern match (includes/startsWith)
	for (const p of jobTypePatterns) {
		if (p.mode === 'includes' && t.includes(p.pattern)) return p.canonical;
		if (p.mode === 'startsWith' && t.startsWith(p.pattern)) return p.canonical;
	}

	return type;
}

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

/**
 * The applicant's preferences this job falls outside of: work arrangement,
 * employment type, experience level. One sentence each, empty when it fits.
 *
 * `checkEligibility` refuses a job for these unless the applicant added it by
 * hand; `scoreMatch` stores them for a hand-added job it scored anyway.
 */
export function preferenceMisses(job: jobs, config: JobMatchConfig): string[] {
	const misses: string[] = [];

	// Parse JSON arrays from job (they can be null, JSON null, or actual arrays)
	const jobWorkLocation = Array.isArray(job.work_location) ? (job.work_location as string[]) : [];
	const jobTypes = Array.isArray(job.job_types) ? (job.job_types as string[]) : [];
	const jobExperienceLevels = Array.isArray(job.experience_levels)
		? (job.experience_levels as string[])
		: [];

	// Work location check (skip if job has no work location data)
	// Normalize scraped work locations to canonical values before comparing
	if (
		jobWorkLocation.length > 0 &&
		config.work_location &&
		config.work_location.length > 0 &&
		!hasArrayOverlap(jobWorkLocation.map(normalizeWorkLocation), config.work_location)
	) {
		misses.push(
			`Work location mismatch: job offers ${jobWorkLocation.join(
				', '
			)} but your preferences are ${config.work_location.join(', ')}`
		);
	}

	// Job types check (skip if job has no type data)
	// Normalize scraped job types to canonical values before comparing
	if (
		jobTypes.length > 0 &&
		config.job_types &&
		config.job_types.length > 0 &&
		!hasArrayOverlap(jobTypes.map(normalizeJobType), config.job_types)
	) {
		misses.push(
			`Job type mismatch: job is ${jobTypes.join(
				', '
			)} but your preferences are ${config.job_types.join(', ')}`
		);
	}

	// Experience level check (skip if job has no level data or user has no
	// preference). Both sides collapse to the canonical buckets — the job's
	// fine-grained taxonomy levels (junior, mid_senior, staff…) and the user's
	// stored labels alike — so this mirrors the source-side filter exactly.
	if (
		jobExperienceLevels.length > 0 &&
		config.experience_levels &&
		config.experience_levels.length > 0
	) {
		const jobBuckets = toExperienceBuckets(jobExperienceLevels);
		const wantBuckets = toExperienceBuckets(config.experience_levels);
		if (
			jobBuckets.length > 0 &&
			wantBuckets.length > 0 &&
			!hasArrayOverlap(jobBuckets, wantBuckets)
		) {
			misses.push(
				`Experience level mismatch: job is ${jobExperienceLevels.join(
					', '
				)} but your preferences are ${config.experience_levels.join(', ')}`
			);
		}
	}

	return misses;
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
	excludeJobIds: number[] = []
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
