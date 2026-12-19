/**
 * Core job matching engine
 * Filters jobs based on preferences and calculates LLM-based match scores
 */

import {
	and,
	dbDirect as db,
	desc,
	eq,
	queryRawDirect as queryRaw,
	sql,
	sqlJoin
} from '#lib/server/db/index.ts';
import {
	collected_data,
	job_match_history,
	job_matches,
	match_config as matchConfigTable,
	profiles
} from '#lib/server/db/schema.ts';
import {
	isInTrace,
	isTelemetryEnabled,
	startTrace,
	traceStep
} from '#lib/server/monitoring/telemetry.ts';
import {
	createJobMatchingAiChat,
	decideMatchedSkills,
	decideMatchScore
} from '#lib/server/ai-chat/job-utils.ts';
import type { ScoreFactors } from '#lib/server/ai-chat/match-decisions.ts';
import { matchPromptVariables } from '#lib/server/ai-chat/match-variables.ts';
import type { Place } from '#lib/data/places.ts';
import { config as appConfig } from '#lib/server/config.ts';
import { OWN_IMPORTS_ONLY } from '#lib/server/jobs/job-access.ts';
import { NON_FIT_FIELDS, NON_SKILL_FIELDS } from '#lib/server/ai-chat/profile-data.ts';
import { exportProfile } from '#lib/server/profile/export.ts';
import { relevantSupportingEvidence } from '#lib/server/documents/retrieval.ts';
import {
	adjacentSkills,
	attributeSkills,
	profileReach,
	skillsTakenForGranted,
	type AdjacentSkill,
	type SkillProvenance
} from '#lib/server/job/match-utils.ts';
import { buildEligibilityFilter, skillGateApplies } from '#lib/server/job/eligibility.ts';
import { findExactSkillMatches, hasArrayOverlap } from './matcher-utils.ts';
import { blendMatchScore } from './match-score.js';
import { recommendationOf, type SkipReason } from '#lib/match-recommendation.ts';
import {
	buildNormalizeMap,
	getPatterns,
	JOB_TYPES,
	WORK_LOCATIONS
} from '#lib/data/job-taxonomy.ts';
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import { refreshPayFitQuietly } from '#lib/server/salary/pay-fit-store.ts';
import { jobRequirements } from '#lib/server/jobs/requirements.ts';
import { profileQualifications } from '#lib/server/profile/qualifications.ts';
import { capScore, judgeRequirements, type RequirementMiss } from '#lib/job-requirements.ts';
import type { ImportSource, Jobs as jobs } from '#lib/server/db/schema.ts';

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
function toDateOrNull(value: unknown): Date | null {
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
 * The profile snapshot every scoring prompt is interpolated with.
 *
 * `runMatcherCycle` refreshes this before it hands out any jobs, so for a long
 * time the check here could assume a row existed. It is not the only caller:
 * the `matcher` BullMQ queue reaches `calculateMatch` directly, with no export
 * step in front of it. A profile that has never been exported therefore threw
 * once per queued job — five lost for one profile at 20:24:29, twelve
 * seconds before the cycle's own export wrote the row at 20:24:41 and the
 * problem disappeared on its own (GlitchTip 12855).
 *
 * Exporting here instead of throwing makes the dependency this function's own
 * to satisfy, so a caller cannot forget it and a first-run profile does not
 * lose its first batch. It still throws when the export genuinely cannot
 * produce a row — that is a fault rather than a race, and `exportProfile`
 * reports it by returning `success: false` rather than raising, so the reason
 * has to be carried across by hand.
 *
 * Exported for the tests: the whole point of the function is which of three
 * outcomes a missing row produces, and driving that through `calculateMatch`
 * would mean mocking the LLM call and the retrieval layer to observe it.
 */
export async function loadCollectedData(profileId: number) {
	const findLatest = () =>
		db.query.collected_data.findFirst({
			where: eq(collected_data.profile_id, profileId),
			orderBy: desc(collected_data.date_updated)
		});

	const existing = await findLatest();
	if (existing) return existing;

	console.log(
		`📦 [Matcher] Profile ${profileId} has no collected_data yet, exporting before scoring...`
	);
	const exported = await exportProfile(profileId);
	if (!exported.success) {
		throw new Error(
			`No collected_data for profile ${profileId} and the export failed: ${exported.message}`
		);
	}

	const created = await findLatest();
	if (!created) {
		throw new Error(`No collected_data for profile ${profileId} even after a successful export`);
	}
	return created;
}

/**
 * Calculate match score using LLM
 * @param profileId - Profile ID
 * @param job - Job to match against
 * @param config - User's matching config
 * @param charge - `false` when the house pays (a corpus pick's first scoring, set
 *   by its promotion through the match job's `houseCharge`)
 * @returns Match result with score and details
 *
 * One trace per match, in the matcher's sample group, with its model calls
 * under it (planning/LANGFUSE.md § Trace model). A caller that checks the job's
 * eligibility first opens the trace itself (traceMatch), so the check is in it.
 */
export async function calculateMatch(
	profileId: number,
	job: jobs,
	config: JobMatchConfig,
	charge?: boolean
): Promise<MatchResult> {
	if (isInTrace()) return scoreMatch(profileId, job, config, charge);
	return traceMatch(profileId, job, () => scoreMatch(profileId, job, config, charge));
}

/**
 * Run `work` as the trace of matching one job, showing the job and the score it
 * got. With telemetry off it only runs `work`.
 */
export async function traceMatch<T extends { score: number; skip_reason: SkipReason | null }>(
	profileId: number,
	job: Pick<jobs, 'id' | 'title' | 'company'>,
	work: () => Promise<T>
): Promise<T> {
	if (!isTelemetryEnabled()) return work();

	const owner = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { user_id: true }
	});
	return startTrace(
		{
			name: 'match_job',
			kind: 'chain',
			sampleGroup: 'matcher',
			userId: owner?.user_id ?? undefined,
			metadata: { profile_id: String(profileId), job_id: String(job.id) },
			input: [job.title ?? `job ${job.id}`, job.company].filter(Boolean).join(' @ ')
		},
		work,
		({ score, skip_reason }) => ({
			output: { score, recommendation: recommendationOf({ score, skip_reason }) }
		})
	);
}

/**
 * The skill pass: which of the job's leftover skills the profile shows, as the
 * job's own skill strings (validated by the caller either way).
 *
 * On TypeSafe's Jev when appConfig.skillMatchProvider says so: one yes/no
 * question per skill (oss ai-chat/skill-decisions.ts). On the
 * `extract_matched_skills` prompt otherwise, and whenever Jev fails, a profile
 * over its size limit included, so a Jev outage costs the prompt's price rather
 * than the job's skill matches.
 */
async function matchLeftoverSkills(
	profileId: number,
	skills: string[],
	charge?: boolean
): Promise<string[]> {
	if (appConfig.skillMatchProvider === 'typesafe') {
		try {
			return await decideMatchedSkills(profileId, skills, { charge });
		} catch (error) {
			console.warn(
				`[Matcher] Jev skill pass failed for profile ${profileId}, using the prompt: ` +
					(error instanceof Error ? error.message : String(error))
			);
		}
	}
	const result = await createJobMatchingAiChat<{ matched_skills: string[] }>(
		profileId,
		'extract_matched_skills',
		{ 'job.skills': skills.join('\n') },
		// Only the job's skill list varies here, so everything above it in the
		// prompt is a cacheable prefix. Keep it that way.
		{ profileDataExclude: NON_SKILL_FIELDS, charge }
	);
	return result.success && Array.isArray(result.response?.matched_skills)
		? result.response.matched_skills
		: [];
}

/** What the model says about a job before the blend. */
interface Verdict {
	/** 0 to 100, on the scale the blend takes. */
	score: number;
	/** Null when Jev decided: it writes no text. */
	summary: string | null;
	strengths: string[] | null;
	gaps: string[] | null;
	/** Jev's answer per factor; null when the prompt decided. */
	factors: ScoreFactors | null;
	aiChatId: number | null;
}

/**
 * The model's score for one job.
 *
 * On TypeSafe's Jev when appConfig.matchScoreProvider says so: one question
 * per factor the prompt weighs, combined with its weights (oss
 * ai-chat/match-decisions.ts). It writes no text, so the summary, strengths and
 * gaps wait until someone opens the job (oss ai-chat/match-explanation.ts).
 *
 * On the `score_job_match` prompt otherwise, and whenever Jev fails, a state
 * over its size limit included, so a Jev outage costs the prompt's price
 * rather than the job's score. The two are on one scale (MATCH_SCORE_LINE),
 * but the prompt's score moves more between calls, and a fallback is logged.
 */
async function judgeJob(
	profileId: number,
	variables: Record<string, string>,
	charge?: boolean
): Promise<Verdict> {
	if (appConfig.matchScoreProvider === 'typesafe') {
		try {
			const decided = await decideMatchScore(profileId, variables, { charge });
			return {
				score: decided.score,
				summary: null,
				strengths: null,
				gaps: null,
				factors: decided.factors,
				aiChatId: decided.aiChatId
			};
		} catch (error) {
			console.warn(
				`[Matcher] Jev score failed for profile ${profileId}, using the prompt: ` +
					(error instanceof Error ? error.message : String(error))
			);
		}
	}

	// `skill_match_percentage` and `matched_skills` are deliberately absent: both
	// were declared here, produced by the model, and then overwritten by the skill
	// pass's numbers before anything read them. The model's own accounting was
	// unreliable as well as unused. Probed 2026-08-26, it returned an EMPTY
	// matched_skills for a profile listing all three of the job's required skills
	// verbatim, which is the argument for the deterministic half rather than
	// against the prompt.
	const aiResult = await createJobMatchingAiChat<{
		score: number;
		summary: string;
		strengths: string[];
		gaps: string[];
	}>(profileId, 'score_job_match', variables, { profileDataExclude: NON_FIT_FIELDS, charge });

	if (!aiResult.success || !aiResult.response) {
		// The cause rides along so the cycle can tell "the provider is down" from
		// "this job could not be scored". Without it both looked the same, and the
		// answer to both was to try the same job again in 30 seconds, forever:
		// 34 attempts on one job in 36 minutes during an invalid-key outage.
		throw new Error(`Failed to calculate match score: ${aiResult.message}`, {
			cause: aiResult.cause
		});
	}

	const result = aiResult.response;
	return {
		score: result.score,
		summary: result.summary || '',
		strengths: result.strengths,
		gaps: result.gaps,
		factors: null,
		aiChatId: aiResult.aiChatId
	};
}

async function scoreMatch(
	profileId: number,
	job: jobs,
	config: JobMatchConfig,
	charge?: boolean
): Promise<MatchResult> {
	// Kept as a precondition, not as prompt input: the prompts load the blob
	// themselves now, but loadProfileData answers a failed export with `{}` and
	// would score the job against an empty profile. This throws instead, which is
	// the only reason the call is still here.
	await loadCollectedData(profileId);

	// Attachment-derived evidence (uploaded docs / analyzed repos) for the
	// projects most relevant to THIS job — surfaces knowledge the profile blob
	// doesn't carry. "" (no cost) when the profile has no attachments.
	const supportingEvidence = await relevantSupportingEvidence(profileId, {
		title: job.title,
		job_description: job.job_description,
		skills_required: Array.isArray(job.skills_required) ? (job.skills_required as string[]) : null
	});

	const verdict = await judgeJob(
		profileId,
		matchPromptVariables(job, config, supportingEvidence),
		charge
	);

	// Build job skills list for validation
	const jobSkillsRequired = Array.isArray(job.skills_required)
		? (job.skills_required as string[])
		: [];
	const jobSkillsPreferred = Array.isArray(job.skills_preferred)
		? (job.skills_preferred as string[])
		: [];
	const allJobSkills = [...jobSkillsRequired, ...jobSkillsPreferred];
	const jobSkillsLower = new Map(allJobSkills.map((s) => [s.toLowerCase(), s]));

	// Step 1: Deterministic exact matching (normalized for casing, spaces, special chars)
	// Skills are semantically expanded first (e.g. "MySQL" → +"SQL") so the
	// exact-match step catches related skills and fewer fall through to the LLM.
	//
	// `profileReach` rather than `getExpandedProfileSkills`: it is the same walk
	// and the same query count, but it also keeps WHICH skill reached what, which
	// the flat list throws away. Costs nothing extra here; the other three callers
	// only need the flat list and are left alone.
	const reach = await profileReach(profileId);
	const exactMatches = findExactSkillMatches(reach.expanded, allJobSkills);
	const attributed = attributeSkills(reach, allJobSkills);

	// Step 2: LLM-based semantic matching for remaining skills
	let llmMatches: string[] = [];
	const unmatchedJobSkills = allJobSkills.filter((s) => !exactMatches.includes(s));

	if (unmatchedJobSkills.length > 0) {
		try {
			const rawSkills = await matchLeftoverSkills(profileId, unmatchedJobSkills, charge);

			// Validate: only keep skills that actually exist in the job's skill lists
			llmMatches = await traceStep(
				'validate_skills',
				'guardrail',
				async () =>
					rawSkills
						.map((skill) => jobSkillsLower.get(skill.toLowerCase()))
						.filter((skill): skill is string => skill !== undefined),
				(kept) => ({
					input: rawSkills,
					output: {
						kept,
						dropped: rawSkills.filter((skill) => !jobSkillsLower.has(skill.toLowerCase()))
					}
				})
			);
		} catch (error) {
			console.warn(`[Matcher] Failed to extract matched skills for job ${job.id}:`, error);
		}
	}

	// Merge deterministic + LLM matches (deduplicated)
	const validatedMatchedSkills = [...new Set([...exactMatches, ...llmMatches])];

	// Anything matched that the graph could not attribute came from the LLM pass.
	// No separate bookkeeping: `llm` is the residue, which also means a future
	// third source cannot silently be mislabelled as one of the first two.
	const matchedSkillDetails: SkillProvenance[] = validatedMatchedSkills.map(
		(skill) => attributed.get(skill) ?? { skill, via: 'llm' as const, depth: 0 }
	);

	// What is still missing, and whether anything in the profile is worth
	// mentioning about it. Computed from the FINAL matched set, so a skill the LLM
	// pass rescued is not also reported as a gap. Nothing here touches
	// `calculatedSkillMatchPct` or the score — an annotated gap is still a gap.
	const adjacent = adjacentSkills(reach, allJobSkills, new Set(validatedMatchedSkills));

	// Skills taken for granted for this applicant leave the percentage: a senior
	// developer matching Git says nothing about fit, and a profile that never
	// listed Git has no gap there (oss job/assumed-levels.ts). They stay when
	// they are all the job lists, so a posting of only those is not scored on
	// nothing, and they stay in matched_skills either way.
	let granted = new Set<string>();
	try {
		granted = await skillsTakenForGranted(profileId, allJobSkills, reach);
		if (allJobSkills.every((skill) => granted.has(skill))) granted = new Set();
	} catch (error) {
		console.warn(`[Matcher] skills taken for granted unavailable for job ${job.id}:`, error);
	}
	const countedJobSkills = allJobSkills.filter((skill) => !granted.has(skill)).length;
	const countedMatches = validatedMatchedSkills.filter((skill) => !granted.has(skill)).length;

	// Calculate skill_match_percentage deterministically from validated matches
	const calculatedSkillMatchPct =
		countedJobSkills > 0 ? Math.round((countedMatches / countedJobSkills) * 100) : 0;

	// 65% model judgement, 35% skill match, capped for postings too thin to
	// judge. See match-score.ts.
	const blendInput = {
		llmScore: verdict.score,
		skillMatchPercentage: calculatedSkillMatchPct,
		descriptionLength: job.job_description?.length ?? 0,
		skillCount: allJobSkills.length
	};
	const adjustedScore = await traceStep(
		'blend_score',
		'span',
		async () => blendMatchScore(blendInput),
		(score) => ({ input: blendInput, output: { score } })
	);

	// The posting's formal requirements, held against the profile: a degree it
	// lacks, a language it does not speak. A hard miss caps the score, so a job
	// the applicant formally does not qualify for does not read as highly
	// recommended (oss lib/job-requirements.ts). Read once per posting and
	// shared; judged here in code. Never fails the match.
	const requirementMisses = await traceStep(
		'judge_requirements',
		'guardrail',
		async () => {
			const requirements = await jobRequirements(job, profileId, { charge });
			if (!requirements) return null;
			return judgeRequirements(requirements, await profileQualifications(profileId));
		},
		(misses) => ({ output: misses })
	).catch((error: unknown) => {
		console.warn(`[Matcher] requirements unavailable for job ${job.id}:`, error);
		return null;
	});
	const finalScore = capScore(adjustedScore, requirementMisses);

	return {
		profileId,
		jobId: job.id,
		score: finalScore,
		score_uncapped: adjustedScore,
		requirement_misses: requirementMisses,
		match_summary: verdict.summary,
		skill_match_percentage: calculatedSkillMatchPct,
		matched_skills: validatedMatchedSkills,
		matched_skill_details: matchedSkillDetails,
		adjacent_skills: adjacent,
		strengths: verdict.strengths,
		gaps: verdict.gaps,
		score_factors: verdict.factors,
		skip_reason: null,
		preference_misses: await handAddedPreferenceMisses(profileId, job, config),
		jobDateUpdated: toDateOrNull(job.date_updated),
		llmPrompt: '', // Prompt is stored in ai_chats table via ai_chat_scoring link
		ai_chat_scoring: verdict.aiChatId
	};
}

/**
 * The preferences a job the applicant added by hand misses, for the score to
 * carry; null for any other job, and for one that misses none. Only a
 * hand-added job gets past the preference checks, so for any other job this
 * would be empty anyway, except where the SQL filter and `preferenceMisses`
 * read a value differently. Asking the importer row keeps that edge from
 * putting a note on an imported job.
 */
async function handAddedPreferenceMisses(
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
		await refreshPayFitQuietly({ matchIds: [newMatch.id] }, 'a new match');
		return { id: newMatch.id, created: true };
	}
}
