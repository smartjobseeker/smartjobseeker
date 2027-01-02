/**
 * Matching in the background: the loop that scores every profile's unmatched
 * jobs, and the worker for the `matcher` queue, where a person's "match this
 * now" and an import's new jobs are scored straight away.
 *
 * Both score through `job/matcher.ts`, and both take a pair's claim first
 * (`job/match-claim.ts`), so the loop and the queue never score one pair
 * twice.
 */
import { Job, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { asc, dbDirect as db, eq } from '#lib/server/db/index.ts';
import {
	collected_data,
	jobs as jobsTable,
	match_config,
	profiles
} from '#lib/server/db/schema.ts';
import {
	calculateMatch,
	checkEligibility,
	createIneligibleMatch,
	getIneligibleUnmatchedJobs,
	getMatchingConfig,
	getUnmatchedJobs,
	housePays,
	importSource,
	readStoredMatch,
	traceMatch,
	upsertJobMatch
} from '#lib/server/job/matcher.ts';
import { getExpandedProfileSkills } from '#lib/server/job/match-utils.ts';
import {
	answeredAlready,
	claimMatch,
	scoredSince,
	stillWantsScoring,
	waitForMatchClaim
} from '#lib/server/job/match-claim.ts';
import {
	setMatcherHeartbeat,
	setMatcherState,
	type MatcherError
} from '#lib/server/job/matcher-state.ts';
import { describeSpendBlock, getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import { getBalance } from '#lib/server/billing/credits.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import { traceStep } from '#lib/server/monitoring/telemetry.ts';
import { isFatalLLMError } from '#lib/server/llm/index.ts';
import { asBackgroundWork } from '#lib/server/llm/background-work.ts';
import { CreditHoldError } from '#lib/server/llm/credit-hold.ts';
import { exportProfile } from '#lib/server/profile/export.ts';
import { getRedisClient } from '#lib/server/queue/redis.ts';
import type { MatchJobData, MatchJobResult } from '#lib/server/queue/match-queue.ts';
import { recommendationOf } from '#lib/match-recommendation.ts';
import { laneCount } from './lanes.ts';
import { noteUnscorable, unscorableJobIds, wasBilled } from './unscorable-jobs.ts';
import {
	benchedJobIds,
	clearJobFailure,
	countBenchedJobs,
	createBackoff,
	isCollectedDataStale,
	isProfileCoolingDown,
	type MatcherBackoff,
	MAX_JOB_ATTEMPTS,
	PROVIDER_COOLDOWN_MS,
	pushBoundedError,
	recordJobFailure,
	recordProviderOutage
} from './matcher-decisions.ts';
import { notifyOutOfCredits } from './out-of-credits-notice.ts';
import { MIN_MATCH_CREDITS, queuedMatchBlock } from './queued-match-block.ts';
import { isBenignWorkerError, type WorkerRuntime } from './runtime.ts';

// Matcher configuration
const MATCHER_INTERVAL_SECONDS = parseInt(process.env.SJS_MATCHER_INTERVAL_SECONDS || '30', 10);
const MATCHER_BATCH_SIZE = parseInt(process.env.SJS_MATCHER_BATCH_SIZE || '10', 10);
/** Who holds a pair the matcher loop is scoring (job/match-claim.ts). One per process. */
const MATCHER_LOOP_HOLDER = `loop:${randomUUID()}`;
// Optional: restrict matcher to a single profile (for debugging)
const MATCHER_PROFILE_ID = process.env.SJS_MATCHER_PROFILE_ID
	? parseInt(process.env.SJS_MATCHER_PROFILE_ID, 10)
	: null;

/** The runtime the loop was started with; until then nothing is shutting down. */
let runtime: WorkerRuntime | null = null;
const isRunning = () => runtime?.isRunning() ?? true;

// ============================================================================
// On-Demand Match Worker (queue-based, for re-match button)
// ============================================================================

// Four lanes: a new profile's first jobs come in by the dozen and someone is
// watching them appear (job/first-picks.ts), and on one lane everyone else's
// "match this now" waited behind them. Two lanes never score one pair twice:
// each takes the pair's claim first (job/match-claim.ts).
const MATCH_QUEUE_CONCURRENCY = laneCount(process.env.SJS_MATCH_QUEUE_CONCURRENCY, 4);

/** The worker for the `matcher` queue: one job per pair someone (or an import) asked to score now. */
export function createMatchWorker(rt: WorkerRuntime): Worker<MatchJobData, MatchJobResult> {
	const matchWorker = new Worker<MatchJobData, MatchJobResult>(
		'matcher',
		async (job: Job<MatchJobData>) => {
			const { profileId, jobId, houseCharge, triggeredBy } = job.data;
			console.log(
				`\n🎯 [Match] Processing job ${job.id}: matching job #${jobId} for profile ${profileId}`
			);

			const jobRecord = await db.query.jobs.findFirst({ where: eq(jobsTable.id, jobId) });
			if (!jobRecord) {
				throw new Error(`Job #${jobId} not found`);
			}

			const config = await getMatchingConfig(profileId);
			if (!config) {
				throw new Error(`No matching config found for profile ${profileId}`);
			}

			// One trace from the eligibility check on, so a job filtered out before
			// scoring shows why.
			const scoreQueuedMatch = (): Promise<MatchJobResult> =>
				traceMatch(profileId, jobRecord, async () => {
					// Check eligibility filters before running the LLM
					const filterFailures = await traceStep(
						'check_eligibility',
						'span',
						async () => {
							const profileSkills = await getExpandedProfileSkills(profileId);
							// This is the path an import takes, and the one that was rejecting the
							// applicant's own postings on a string compare. A job they added by
							// hand passes their preferences too.
							const source = await importSource(profileId, jobId);
							return checkEligibility(
								jobRecord,
								config,
								profileSkills,
								source !== null,
								source === 'manual'
							);
						},
						(failures) => ({ output: { eligible: !failures, failures: failures ?? [] } })
					);

					if (filterFailures) {
						console.log(
							`⛔ [Match] Job #${jobId} failed eligibility: ${filterFailures.join('; ')}`
						);

						// Store as a "no match" with filter failure explanation
						await upsertJobMatch({
							profileId,
							jobId,
							score: 0,
							match_summary:
								'This job does not match your profile preferences and was filtered out before AI scoring.',
							skill_match_percentage: 0,
							matched_skills: [],
							matched_skill_details: [],
							adjacent_skills: [],
							strengths: [],
							gaps: filterFailures,
							skip_reason: 'filtered_out',
							jobDateUpdated: jobRecord.date_updated,
							llmPrompt: '',
							ai_chat_scoring: null
						});

						return { score: 0, skip_reason: 'filtered_out' };
					}

					// Only here, where the model is about to be called: the filter above
					// costs nothing.
					const blocked = await queuedMatchBlock(profileId, { houseCharge });
					if (blocked) throw new Error(`Job #${jobId} not scored: ${blocked}`);

					const matchResult = await asBackgroundWork(() =>
						calculateMatch(profileId, jobRecord, config, houseCharge ? false : undefined)
					).catch(async (error: unknown) => {
						// Counted with the loop's own, or the next import that meets this
						// posting pays for three more tries (SEC-085).
						if (wasBilled(error)) await noteUnscorable(profileId, jobId);
						throw error;
					});
					await upsertJobMatch(matchResult);
					await claim?.scored();

					return {
						score: matchResult.score,
						skip_reason: matchResult.skip_reason
					};
				});

			// The matcher loop scores the same pairs, so take the pair first, waiting
			// for the loop if it is on this one (job/match-claim.ts).
			const redis = getRedisClient();
			const claim = await waitForMatchClaim(redis, profileId, jobId, `queue:${job.id}`);
			if (!claim) {
				console.warn(
					`⚠️ [Match] Job #${jobId} for profile ${profileId} is still being scored elsewhere after the wait; scoring it without a claim`
				);
			}
			try {
				// A score written since this was asked for is the answer: an import's
				// job the loop got to first, or a re-parse whose flag the loop picked
				// up while this sat in the queue. Scoring again would charge twice.
				const stored = await readStoredMatch(profileId, jobId);
				const scoredSinceAsked = await scoredSince(redis, profileId, jobId, job.timestamp);
				// A job queued before `triggeredBy` existed is treated as a person's.
				if (stored && answeredAlready(stored, triggeredBy ?? 'user', scoredSinceAsked)) {
					console.log(
						`↩️  [Match] Job #${jobId} for profile ${profileId} was scored while this waited; returning that score`
					);
					return { score: stored.score, skip_reason: stored.skip_reason };
				}
				return await scoreQueuedMatch();
			} finally {
				await claim?.release();
			}
		},
		{
			connection: rt.connection,
			concurrency: MATCH_QUEUE_CONCURRENCY
		}
	);

	matchWorker.on('completed', (job, result) => {
		console.log(
			`✅ [Match] Job ${job.id} completed: score ${result.score}/100 (${recommendationOf(result)})`
		);
	});

	matchWorker.on('failed', (job, error) => {
		console.error(`❌ [Match] Job ${job?.id} failed:`, error.message);
	});

	matchWorker.on('error', (error) => {
		if (isBenignWorkerError(error)) {
			return;
		}
		console.error('[Match] Worker error:', error);
	});

	return matchWorker;
}

// ============================================================================
// Matcher Loop
// ============================================================================

// Per-profile cumulative matcher stats (persisted across cycles for Redis state reporting)
const MAX_RECENT_ERRORS = 50;
const matcherStats = new Map<
	number,
	{ totalMatched: number; totalFailed: number; recentErrors: MatcherError[] }
>();

function getProfileStats(profileId: number) {
	if (!matcherStats.has(profileId)) {
		matcherStats.set(profileId, { totalMatched: 0, totalFailed: 0, recentErrors: [] });
	}
	return matcherStats.get(profileId)!;
}

/**
 * Per-profile failure memory. See matcher-decisions.ts for why it exists and
 * why it is here rather than in a `job_matches` row.
 */
const matcherBackoff = new Map<number, MatcherBackoff>();

function getProfileBackoff(profileId: number): MatcherBackoff {
	let backoff = matcherBackoff.get(profileId);
	if (!backoff) {
		backoff = createBackoff();
		matcherBackoff.set(profileId, backoff);
	}
	return backoff;
}

async function updateMatcherState(
	profileId: number,
	partial: {
		currentJobId?: number | null;
		currentJobTitle?: string | null;
		cycleProcessed?: number;
		cycleBatchSize?: number;
		totalCycles?: number;
	}
): Promise<void> {
	const stats = getProfileStats(profileId);
	const backoff = getProfileBackoff(profileId);
	const now = Date.now();
	const paused = isProfileCoolingDown(backoff, now);
	const benched = countBenchedJobs(backoff, now);
	try {
		await setMatcherState(profileId, {
			active: true,
			profileId,
			currentJobId: partial.currentJobId ?? null,
			currentJobTitle: partial.currentJobTitle ?? null,
			cycleProcessed: partial.cycleProcessed ?? 0,
			cycleBatchSize: partial.cycleBatchSize ?? 0,
			totalCycles: partial.totalCycles ?? 0,
			totalMatched: stats.totalMatched,
			totalFailed: stats.totalFailed,
			recentErrors: stats.recentErrors,
			backoff:
				paused || benched > 0
					? {
							until: paused ? new Date(backoff.profileCooldownUntil).toISOString() : null,
							reason: paused ? backoff.cooldownReason : null,
							benchedJobs: benched
						}
					: null,
			lastUpdated: new Date().toISOString()
		});
	} catch {
		// Non-fatal — don't break the matcher loop
	}
}

/**
 * Get all profile IDs that have a match_config record.
 * If SJS_MATCHER_PROFILE_ID is set, only return that profile.
 */
async function getMatcherProfileIds(): Promise<number[]> {
	if (MATCHER_PROFILE_ID) {
		return [MATCHER_PROFILE_ID];
	}
	const configs = await db.query.match_config.findMany({
		columns: { profile_id: true },
		orderBy: asc(match_config.profile_id)
	});
	return configs.map((c: { profile_id: number }) => c.profile_id);
}

/**
 * Label unmatched-but-ineligible jobs (those that fail hard filters) as score-0
 * non-matches so they aren't re-queried every cycle. Returns how many were
 * labeled. Best-effort — failures are logged, never thrown.
 */
async function labelIneligibleJobs(
	profileId: number,
	config: Parameters<typeof getIneligibleUnmatchedJobs>[1],
	profileSkills: Parameters<typeof getIneligibleUnmatchedJobs>[2],
	cycleCount: number
): Promise<number> {
	try {
		const ineligibleJobs = await getIneligibleUnmatchedJobs(
			profileId,
			config,
			profileSkills,
			MATCHER_BATCH_SIZE
		);

		if (ineligibleJobs.length > 0) {
			console.log(
				`🚫 [Matcher] Cycle ${cycleCount}: Labeling ${ineligibleJobs.length} ineligible job(s)`
			);

			for (const job of ineligibleJobs) {
				if (!isRunning()) break;
				const source = await importSource(profileId, job.id);
				const failureReasons = checkEligibility(
					job,
					config,
					profileSkills,
					source !== null,
					source === 'manual'
				) ?? ['Does not meet eligibility criteria'];
				await upsertJobMatch(createIneligibleMatch(profileId, job, failureReasons));
			}
		}

		return ineligibleJobs.length;
	} catch (error) {
		console.warn(
			'[Matcher] Failed to label ineligible jobs:',
			error instanceof Error ? error.message : String(error)
		);
		return 0;
	}
}

async function runMatcherCycle(
	profileId: number,
	cycleCount: number
): Promise<{ matched: number; failed: number }> {
	const stats = { matched: 0, failed: 0 };
	const backoff = getProfileBackoff(profileId);

	// The provider was down recently enough that there is no point asking it
	// again yet. Checked before any query: the cheapest cycle is the one that
	// does not start, and the alternative — re-reading the same ten jobs every
	// 30s to fail on all ten — is what this exists to stop.
	if (isProfileCoolingDown(backoff, Date.now())) {
		if (cycleCount % 10 === 1) {
			const seconds = Math.ceil((backoff.profileCooldownUntil - Date.now()) / 1000);
			console.log(
				`⏳ [Matcher] Cycle ${cycleCount}: Profile ${profileId} backing off after an AI provider failure (${seconds}s left)`
			);
		}
		// Keep publishing while paused. The state key lives 120s and the pause is
		// 300s, so returning quietly would let the key expire and the dashboard
		// would show a profile that had simply stopped — the thing this pause is
		// most likely to be mistaken for.
		await updateMatcherState(profileId, { totalCycles: cycleCount });
		return stats;
	}

	try {
		// Reload config and skills each cycle so user changes take effect
		const config = await getMatchingConfig(profileId);
		if (!config) {
			if (cycleCount % 10 === 1) {
				console.log(`⏳ [Matcher] Cycle ${cycleCount}: No matching config, waiting...`);
			}
			return stats;
		}
		// Opening the preferences page creates the row empty, and clearing either
		// list stores NULL. buildEligibilityFilter throws on both, which made such
		// a profile a cycle error, and a tracker event, every 30 seconds until its
		// owner picked something. It is a profile with nothing to match yet, the
		// same as one with no row (corpus picks and match-counts already say so).
		if (!config.work_location?.length || !config.job_types?.length) {
			if (cycleCount % 10 === 1) {
				console.log(
					`⏳ [Matcher] Cycle ${cycleCount}: Profile ${profileId} has no work location or job type chosen, waiting...`
				);
			}
			return stats;
		}

		const profileSkills = await getExpandedProfileSkills(profileId);
		if (profileSkills.length === 0) {
			if (cycleCount % 10 === 1) {
				console.log(`⏳ [Matcher] Cycle ${cycleCount}: No profile skills, waiting...`);
			}
			return stats;
		}

		// Check the account, then its balance, before matching.
		//
		// The account question is the one this cycle used to skip entirely: it read
		// no user state at all, so an expired demo went on being scored for six
		// weeks after the sweep had de-approved it — 899 calls and 12.3M input
		// tokens in eight days, reproducing matches nobody could see. The balance
		// check below did not catch that, because matching charged no credits then.
		//
		// getSpendEligibility also carries the orphan guard that used to live here:
		// `profiles.user_id` has no FK to `users`, so a hard-deleted user can leave
		// a profile row behind. getBalance() upserts into credit_balances (which
		// *does* FK users.id), so an absent owner throws a foreign-key violation
		// that crashes the whole cycle — and the matcher just retries it every ~15s
		// forever (GlitchTip Worker issue #41). Skip instead.
		const profileOwner = await db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { user_id: true }
		});
		let onlyOnTheHouse = false;
		if (profileOwner?.user_id) {
			// Background work, so the idle rule applies too: nobody has used the
			// account for a month. The next visit resumes matching, newest jobs first.
			const eligibility = await getSpendEligibility(profileOwner.user_id, { background: true });
			if (!eligibility.allowed) {
				if (cycleCount % 10 === 1) {
					console.warn(
						`⚠️ [Matcher] Cycle ${cycleCount}: Profile ${profileId} not eligible for matching (${describeSpendBlock(eligibility.reason)}), skipping`
					);
				}
				return stats;
			}

			// Without credits it scores what we pay for: the jobs this server finds for
			// people go on when their plan is used up, and the match queue, which scores
			// those first, can have dropped one.
			const balance = await getBalance(profileOwner.user_id, { background: true });
			onlyOnTheHouse = balance.available < MIN_MATCH_CREDITS;
			if (onlyOnTheHouse) {
				if (cycleCount % 10 === 1) {
					console.log(
						`⏳ [Matcher] Cycle ${cycleCount}: Profile ${profileId} out of credits (${balance.available} available), only the jobs found for it`
					);
				}
				await notifyOutOfCredits(profileOwner.user_id, balance);
			}
		}

		// Ensure collected_data is fresh before matching
		// Only re-export when profile was updated more recently than collected_data
		const [profileRow, collectedRow] = await Promise.all([
			db.query.profiles.findFirst({
				where: eq(profiles.id, profileId),
				columns: { date_updated: true }
			}),
			db.query.collected_data.findFirst({
				where: eq(collected_data.profile_id, profileId),
				columns: { date_updated: true }
			})
		]);

		if (
			isCollectedDataStale({
				profileDateUpdated: profileRow?.date_updated ?? null,
				collected: collectedRow
			})
		) {
			console.log(
				`📦 [Matcher] Cycle ${cycleCount}: Refreshing collected_data for profile ${profileId}...`
			);
			// exportProfile reports failure by returning, not raising, so ignoring
			// the result meant a failed refresh looked exactly like a successful
			// one — the cycle carried on and scored every job against a stale
			// snapshot, or against none at all. calculateMatch now recovers from
			// the "none at all" case itself; this is so the staler variant, which
			// nothing downstream can detect, is at least visible in the log.
			const refreshed = await exportProfile(profileId);
			if (!refreshed.success) {
				console.warn(
					`⚠️ [Matcher] Cycle ${cycleCount}: collected_data refresh failed for profile ${profileId}: ${refreshed.message}`
				);
			}
		}

		const benched = [
			...new Set([...benchedJobIds(backoff, Date.now()), ...(await unscorableJobIds(profileId))])
		];
		const unmatchedJobs = await getUnmatchedJobs(
			profileId,
			config,
			profileSkills,
			MATCHER_BATCH_SIZE,
			benched,
			{ onTheHouse: onlyOnTheHouse }
		);

		if (unmatchedJobs.length === 0) {
			// No eligible jobs — but there may be ineligible ones to label.
			const labeled = await labelIneligibleJobs(profileId, config, profileSkills, cycleCount);
			if (labeled === 0 && cycleCount % 10 === 1) {
				console.log(`⏳ [Matcher] Cycle ${cycleCount}: No unmatched jobs, waiting...`);
			}

			// Update state: idle, no jobs to process
			await updateMatcherState(profileId, { totalCycles: cycleCount });
			return stats;
		}

		console.log(
			`\n📦 [Matcher] Cycle ${cycleCount}: Found ${unmatchedJobs.length} unmatched job(s)`
		);

		let processed = 0;
		for (const job of unmatchedJobs) {
			if (!isRunning()) break;

			// Publish current job being processed
			await setMatcherHeartbeat();
			await updateMatcherState(profileId, {
				currentJobId: job.id,
				currentJobTitle: job.title || 'Untitled',
				cycleProcessed: processed,
				cycleBatchSize: unmatchedJobs.length,
				totalCycles: cycleCount
			});

			// The match queue scores the same pairs (an import, a re-score someone
			// asked for). Whoever holds the pair scores it; without it, move on:
			// the row is there by the next cycle (job/match-claim.ts).
			const claim = await claimMatch(getRedisClient(), profileId, job.id, MATCHER_LOOP_HOLDER);
			if (!claim) {
				processed++;
				continue;
			}
			try {
				// And it may have been scored between this cycle's query and the claim.
				const stored = await readStoredMatch(profileId, job.id);
				if (!stillWantsScoring(stored)) {
					processed++;
					continue;
				}
				const onTheHouse = housePays(await importSource(profileId, job.id), stored);
				try {
					console.log(`🔍 [Matcher] Matching job #${job.id} (${job.title || 'Untitled'})...`);

					const matchResult = await asBackgroundWork(() =>
						calculateMatch(profileId, job, config, onTheHouse ? false : undefined)
					);
					await upsertJobMatch(matchResult);
					await claim.scored();
					clearJobFailure(backoff, job.id);

					// Credits are charged per AI call inside createAndGenerateAiChat

					console.log(
						`✅ [Matcher] Job #${job.id} - Score: ${matchResult.score}/100 (${recommendationOf(matchResult)})`
					);
					stats.matched++;
					getProfileStats(profileId).totalMatched++;
				} catch (error) {
					// Not a failure: the account's other calls used up its credits. The
					// next cycle asks whether it may spend before it starts.
					if ((error as { cause?: unknown } | null)?.cause instanceof CreditHoldError) {
						console.log(`⏸️  [Matcher] Job #${job.id} waits for credits`);
						processed++;
						break;
					}
					console.error(
						`❌ [Matcher] Failed to match job #${job.id}:`,
						error instanceof Error ? error.message : String(error)
					);
					errorTracker.logError(
						'Failed to match job',
						error instanceof Error ? error : new Error(String(error)),
						{ operation: 'matcher.matchJob', metadata: { jobId: job.id } }
					);
					stats.failed++;
					const profileStats = getProfileStats(profileId);
					profileStats.totalFailed++;
					pushBoundedError(
						profileStats.recentErrors,
						{
							jobId: job.id,
							jobTitle: job.title || 'Untitled',
							message: error instanceof Error ? error.message : String(error),
							timestamp: new Date().toISOString()
						},
						MAX_RECENT_ERRORS
					);

					// Whose failure was it? `calculateMatch` carries the provider's error
					// as the cause, so a quota, a rejected key or a rate limit is
					// recognisable here rather than inferred from prose.
					const cause = (error as { cause?: unknown })?.cause;
					if (isFatalLLMError(cause)) {
						// Nothing is wrong with these jobs, so do not hold it against them:
						// benching the batch would lock out ten good jobs for an hour over a
						// five-minute outage. Stop the cycle and leave the profile alone.
						recordProviderOutage(
							backoff,
							Date.now(),
							error instanceof Error ? error.message : String(error)
						);
						console.warn(
							`⏸️  [Matcher] AI provider unavailable, pausing profile ${profileId} for ${
								PROVIDER_COOLDOWN_MS / 1000
							}s: ${error instanceof Error ? error.message : String(error)}`
						);
						processed++;
						break;
					}

					if (wasBilled(error)) await noteUnscorable(profileId, job.id);
					if (recordJobFailure(backoff, job.id, Date.now())) {
						console.warn(
							`⏭️  [Matcher] Job #${job.id} failed ${MAX_JOB_ATTEMPTS}x — leaving it out of the next batches`
						);
					}
				}
			} finally {
				await claim.release();
			}
			processed++;
		}

		// Label ineligible unmatched jobs as non-matches (score 0)
		if (isRunning()) {
			await labelIneligibleJobs(profileId, config, profileSkills, cycleCount);
		}

		// Update state: cycle complete, no current job
		await updateMatcherState(profileId, {
			cycleProcessed: processed,
			cycleBatchSize: unmatchedJobs.length,
			totalCycles: cycleCount
		});

		console.log(
			`📊 [Matcher] Cycle ${cycleCount} complete: ${stats.matched} matched, ${stats.failed} failed`
		);
	} catch (error) {
		console.error(
			'❌ [Matcher] Cycle error:',
			error instanceof Error ? error.message : String(error)
		);
		errorTracker.logError(
			'Matcher cycle error',
			error instanceof Error ? error : new Error(String(error)),
			{ operation: 'matcher.cycle', metadata: { cycleCount } }
		);
	}

	return stats;
}

/**
 * The matcher loop: every profile with match settings, every
 * `SJS_MATCHER_INTERVAL_SECONDS`, scores its unmatched jobs in batches.
 */
export async function startMatcherLoop(worker: WorkerRuntime): Promise<void> {
	runtime = worker;
	const rt = worker;
	console.log('\n========================================');
	console.log('🔄 [Matcher] Starting multi-profile matcher');
	console.log('========================================');
	console.log(`   Poll interval: ${MATCHER_INTERVAL_SECONDS}s`);
	console.log(`   Batch size: ${MATCHER_BATCH_SIZE}`);
	if (MATCHER_PROFILE_ID) {
		console.log(`   Restricted to profile: ${MATCHER_PROFILE_ID}`);
	} else {
		console.log('   Mode: all profiles with match_config');
	}
	console.log('========================================\n');

	let cycleCount = 0;

	async function runAllProfiles() {
		if (!isRunning()) return;
		cycleCount++;

		await setMatcherHeartbeat();

		const profileIds = await getMatcherProfileIds();
		if (profileIds.length === 0) {
			if (cycleCount % 10 === 1) {
				console.log(`⏳ [Matcher] Cycle ${cycleCount}: No profiles with match_config, waiting...`);
			}
			return;
		}

		if (cycleCount === 1 || cycleCount % 10 === 0) {
			console.log(`\n📦 [Matcher] Cycle ${cycleCount}: Processing ${profileIds.length} profile(s)`);
		}

		for (const profileId of profileIds) {
			if (!isRunning()) break;
			// Per profile and per job (in the cycle), not once a pass: a pass over
			// a backlog outlasts the heartbeat's two minutes many times over.
			await setMatcherHeartbeat();
			await runMatcherCycle(profileId, cycleCount);
		}
	}

	// The first pass is as long as the backlog, so it is not awaited: startup
	// goes on to the scheduler, the recoveries and the watchdog while it runs.
	await rt.periodicJobs.start({
		name: 'Matcher',
		intervalMs: MATCHER_INTERVAL_SECONDS * 1000,
		runAtStart: 'background',
		run: runAllProfiles
	});

	console.log('✅ [Matcher] Started, polling for unmatched jobs...\n');
}
