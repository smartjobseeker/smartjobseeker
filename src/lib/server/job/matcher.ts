/**
 * Core job matching engine
 * Filters jobs based on preferences and calculates LLM-based match scores
 */

import { CreditHoldError } from '#lib/server/llm/credit-hold.ts';
import { dbDirect as db, desc, eq } from '#lib/server/db/index.ts';
import { collected_data, profiles } from '#lib/server/db/schema.ts';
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
import { config as appConfig } from '#lib/server/config.ts';
import { NON_FIT_FIELDS, NON_SKILL_FIELDS } from '#lib/server/ai-chat/profile-data.ts';
import { exportProfile } from '#lib/server/profile/export.ts';
import { relevantSupportingEvidence } from '#lib/server/documents/retrieval.ts';
import {
	adjacentSkills,
	attributeSkills,
	profileReach,
	skillsTakenForGranted,
	type SkillProvenance
} from '#lib/server/job/match-utils.ts';
import { findExactSkillMatches } from './matcher-utils.ts';
import { blendMatchScore } from './match-score.js';
import { recommendationOf, type SkipReason } from '#lib/match-recommendation.ts';
import { jobRequirements } from '#lib/server/jobs/requirements.ts';
import { profileQualifications } from '#lib/server/profile/qualifications.ts';
import { capScore, judgeRequirements } from '#lib/job-requirements.ts';
import type { Jobs as jobs } from '#lib/server/db/schema.ts';
import { type JobMatchConfig, type MatchResult, toDateOrNull } from './matcher/config.js';
import { handAddedPreferenceMisses } from './matcher/eligibility.js';

export { type JobMatchConfig, type MatchResult, getMatchingConfig } from './matcher/config.js';
export {
	importSource,
	preferenceMisses,
	checkEligibility,
	filterEligibleJobs,
	getUnmatchedJobs,
	getIneligibleUnmatchedJobs
} from './matcher/eligibility.js';
export {
	createIneligibleMatch,
	housePays,
	readStoredMatch,
	upsertJobMatch
} from './matcher/store.js';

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
 * @param charge - `false` when the house pays (a corpus pick's first scoring: the
 *   match job's `houseCharge`, and `housePays` in the loop)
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
export async function matchLeftoverSkills(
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
	if (result.cause instanceof CreditHoldError) throw result.cause;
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
			// Out of credits halfway: a score without the skills would stay too low.
			if (error instanceof CreditHoldError) {
				throw new Error(`Skills not matched: ${error.message}`, { cause: error });
			}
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
