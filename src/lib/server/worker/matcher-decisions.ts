/**
 * Pure decision helpers for the per-profile matcher cycle.
 *
 * The matcher's main loop is mostly DB orchestration, but there are two
 * tricky bits worth pinning with unit tests:
 *
 *  1. "Should we re-export collected_data before matching?" — a 4-way
 *     condition with implicit assumptions about null timestamps.
 *  2. "Track the last N errors per profile" — a bounded ring-buffer that
 *     could drift off-by-one or forget the eviction step.
 */

/** Timestamp pair the staleness check needs from each table. */
export interface StaleSourceState {
	/** date_updated from the profile row (or null if never updated). */
	profileDateUpdated: Date | null;
	/** Result of `collected_data.findFirst` for this profile, or null/undefined if none yet. */
	collected: { date_updated: Date | null } | null | undefined;
}

/**
 * True if the matcher should re-run `exportProfile` before processing jobs:
 *
 *  - There's no collected_data row at all (first export needed), OR
 *  - The profile's `date_updated` is set AND either:
 *    - the collected_data row has no `date_updated` (legacy/incomplete), OR
 *    - the profile was updated *after* the last collected_data export.
 *
 * Returns false if the profile hasn't been updated yet (nothing to do).
 */
export function isCollectedDataStale(state: StaleSourceState): boolean {
	if (!state.collected) return true;
	if (!state.profileDateUpdated) return false;
	if (!state.collected.date_updated) return true;
	return state.profileDateUpdated > state.collected.date_updated;
}

/**
 * Append `error` to `errors`, evicting the oldest entry if the buffer would
 * exceed `max`. Mutates the array in place — returns it for chaining.
 *
 * Used by the per-profile matcher stats so the dashboard can show "last few
 * failures" without unbounded memory growth.
 */
export function pushBoundedError<T>(errors: T[], error: T, max: number): T[] {
	errors.push(error);
	if (errors.length > max) {
		errors.shift();
	}
	return errors;
}

// ---------------------------------------------------------------------------
// Failure back-off
// ---------------------------------------------------------------------------

/**
 * Why the matcher needs to remember a failure at all.
 *
 * A successful score writes a `job_matches` row, and that row is what takes
 * the job out of `getUnmatchedJobs`. A failed score writes nothing, so the job
 * is still unmatched, still near the head of the next batch, and tried again
 * in ~30 seconds — with no counter anywhere and no condition that ends it.
 * Measured on dev: 34 attempts on one job in 36 minutes against an invalid API
 * key, and 393 failed calls across 83 jobs in a single hour.
 *
 * Writing a row would have been the obvious fix and is the wrong one: the jobs
 * list filters on score, so a placeholder row hides the job from the user
 * permanently. Losing a job is worse than retrying it. So the memo is here, in
 * the worker, and it is deliberately forgetful — every record expires, which
 * both bounds the memory and means nothing is benched for good.
 *
 * Two shapes of failure, two responses:
 *
 *  - The provider is down (quota, key, rate limit). Nothing is wrong with the
 *    jobs, so blaming them would bench hundreds of good ones. Stop the cycle
 *    and leave the whole profile alone for a few minutes.
 *  - This job could not be scored. Count it; after a few tries, leave it out
 *    of the batch so it stops crowding out the jobs behind it.
 */

/** Failures on one job before it is left out of the batch. */
export const MAX_JOB_ATTEMPTS = 3;

/**
 * How long a failure is remembered. Doubles as the bench term: a job over
 * MAX_JOB_ATTEMPTS sits out this long, and a job under it has its count
 * forgotten, so an occasional failure never accumulates into a ban.
 */
export const JOB_FAILURE_MEMORY_MS = 60 * 60 * 1000;

/** How long a profile is skipped after the provider turns out to be down. */
export const PROVIDER_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Ceiling on remembered jobs per profile. Not expected to bind — records
 * expire on their own — but an unbounded map in a process that runs for weeks
 * is the kind of thing that only shows up as a slow leak.
 */
export const MAX_REMEMBERED_JOBS = 500;

interface JobFailureRecord {
	failures: number;
	/** Epoch ms after which this record is forgotten entirely. */
	until: number;
}

export interface MatcherBackoff {
	/** Epoch ms before which this profile is not worth a cycle at all. */
	profileCooldownUntil: number;
	/** The provider failure that caused the pause, for the dashboard to show. */
	cooldownReason: string | null;
	jobs: Map<number, JobFailureRecord>;
}

export function createBackoff(): MatcherBackoff {
	return { profileCooldownUntil: 0, cooldownReason: null, jobs: new Map() };
}

/** True while the provider looked unavailable recently enough to skip a cycle. */
export function isProfileCoolingDown(backoff: MatcherBackoff, now: number): boolean {
	return now < backoff.profileCooldownUntil;
}

/** Bench the whole profile: the failure was the provider's, not any job's. */
export function recordProviderOutage(backoff: MatcherBackoff, now: number, reason: string): void {
	backoff.profileCooldownUntil = now + PROVIDER_COOLDOWN_MS;
	backoff.cooldownReason = reason;
}

/**
 * Count a failure against one job. Returns true once the job has failed enough
 * times to be left out of the next batches.
 */
export function recordJobFailure(backoff: MatcherBackoff, jobId: number, now: number): boolean {
	const existing = backoff.jobs.get(jobId);
	const failures = existing && now < existing.until ? existing.failures + 1 : 1;
	backoff.jobs.set(jobId, { failures, until: now + JOB_FAILURE_MEMORY_MS });

	// Insertion order is age order, so the first key is the oldest.
	if (backoff.jobs.size > MAX_REMEMBERED_JOBS) {
		const oldest = backoff.jobs.keys().next();
		if (!oldest.done) backoff.jobs.delete(oldest.value);
	}

	return failures >= MAX_JOB_ATTEMPTS;
}

/** Forget a job's failures — it scored. */
export function clearJobFailure(backoff: MatcherBackoff, jobId: number): void {
	backoff.jobs.delete(jobId);
}

/**
 * Jobs to leave out of the next batch, pruning anything whose record has
 * expired. Called once per cycle, which is what keeps the map from growing.
 */
export function benchedJobIds(backoff: MatcherBackoff, now: number): number[] {
	const benched: number[] = [];
	for (const [jobId, record] of backoff.jobs) {
		if (now >= record.until) {
			backoff.jobs.delete(jobId);
			continue;
		}
		if (record.failures >= MAX_JOB_ATTEMPTS) benched.push(jobId);
	}
	return benched;
}

/**
 * How many jobs are currently benched, without pruning anything.
 *
 * Separate from {@link benchedJobIds} because this one is read on the display
 * path, several times per cycle: expiring records there would mean the count
 * shown depends on how often someone looked at it.
 */
export function countBenchedJobs(backoff: MatcherBackoff, now: number): number {
	let count = 0;
	for (const record of backoff.jobs.values()) {
		if (now < record.until && record.failures >= MAX_JOB_ATTEMPTS) count++;
	}
	return count;
}
