/**
 * One scoring of a profile/job pair at a time, and one per request.
 *
 * Two paths score a job for a profile: the match queue (an import enqueues a
 * job so the score shows within seconds, and the re-match and re-parse buttons
 * enqueue one and wait for it) and the matcher loop, which every 30 seconds
 * scores whatever has no match row or has a re-score flagged. Neither knew
 * about the other. A job imported while the queue was busy sat in both lists,
 * a re-parse flags the row AND enqueues, and each path then made the model
 * calls and charged for them. On dev 65 pairs were scored twice within five
 * minutes over 60 days.
 *
 * Two keys in Redis settle it:
 *
 * - the **claim**, held while a pair is being scored. Whoever does not get it
 *   does not score: the loop moves on, the queue waits for the holder.
 * - the **scored mark**, the time a scoring last finished. A queue job made
 *   before that time has its answer already and returns the stored score
 *   instead of buying a second one.
 *
 * Both expire by themselves, so a worker that dies mid-scoring delays a pair
 * by at most the claim's lifetime and never blocks it.
 */

const CLAIM_PREFIX = 'sjs:match-claim:';
const SCORED_PREFIX = 'sjs:match-scored:';

/**
 * How long a claim outlives its holder. Longer than a scoring ever takes (two
 * model calls, each with its own retries), and not renewed: a claim that
 * outlasts a dead worker only delays the pair by this much.
 */
export const MATCH_CLAIM_TTL_MS = 10 * 60_000;
/**
 * How long a finished scoring is remembered. It only has to outlast the wait
 * of a queue job made before it, and the match queue is drained in order.
 */
export const MATCH_SCORED_TTL_MS = 6 * 60 * 60_000;

/** How long a queue job waits for a claim before it scores without one. */
export const MATCH_CLAIM_WAIT_MS = 90_000;
const MATCH_CLAIM_POLL_MS = 500;

// Only the holder drops a claim. In Lua so the check and the delete are one
// step: a claim that expired and was taken by another scorer between a GET
// and a DEL would otherwise be deleted out from under it.
const RELEASE_SCRIPT =
	"if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/** The few ioredis calls the claim needs, so tests can supply a fake. */
export interface ClaimRedis {
	set(key: string, value: string, px: 'PX', ttlMs: number, nx: 'NX'): Promise<'OK' | null>;
	set(key: string, value: string, px: 'PX', ttlMs: number): Promise<'OK'>;
	get(key: string): Promise<string | null>;
	/** Runs a Lua script on the Redis server (EVAL). Nothing is evaluated in this process. */
	eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

export interface MatchClaim {
	/** Record that a scoring of the pair finished now. Call after the row is written. */
	scored(): Promise<void>;
	/** Drop the claim, if it is still ours. Safe to call twice. */
	release(): Promise<void>;
}

const pairKey = (prefix: string, profileId: number, jobId: number) =>
	`${prefix}${profileId}:${jobId}`;

/**
 * Take the pair for `holder`, or null when another scorer has it.
 *
 * Fails open: if Redis cannot be asked, the caller gets a claim that does
 * nothing and scores as it did before this existed. A double charge now and
 * then is a smaller failure than no scores at all.
 */
export async function claimMatch(
	redis: ClaimRedis,
	profileId: number,
	jobId: number,
	holder: string
): Promise<MatchClaim | null> {
	const key = pairKey(CLAIM_PREFIX, profileId, jobId);
	let taken: 'OK' | null;
	try {
		taken = await redis.set(key, holder, 'PX', MATCH_CLAIM_TTL_MS, 'NX');
	} catch (err) {
		console.warn(
			`[Match claim] Could not claim profile ${profileId} job ${jobId}, scoring without:`,
			err instanceof Error ? err.message : String(err)
		);
		return { scored: async () => {}, release: async () => {} };
	}
	if (taken !== 'OK') return null;

	let released = false;
	return {
		async scored() {
			try {
				await redis.set(
					pairKey(SCORED_PREFIX, profileId, jobId),
					String(Date.now()),
					'PX',
					MATCH_SCORED_TTL_MS
				);
			} catch (err) {
				// Without the mark a queue job made earlier scores again: the
				// old behaviour, for one pair.
				console.warn(
					`[Match claim] Could not mark profile ${profileId} job ${jobId} as scored:`,
					err instanceof Error ? err.message : String(err)
				);
			}
		},
		async release() {
			if (released) return;
			released = true;
			try {
				await redis.eval(RELEASE_SCRIPT, 1, key, holder);
			} catch (err) {
				// It expires by itself within the TTL.
				console.warn(
					`[Match claim] Could not release profile ${profileId} job ${jobId}:`,
					err instanceof Error ? err.message : String(err)
				);
			}
		}
	};
}

/**
 * Take the pair, waiting for whoever holds it. Null when the holder is still
 * at it after `waitMs`; the caller then decides whether to score regardless.
 */
export async function waitForMatchClaim(
	redis: ClaimRedis,
	profileId: number,
	jobId: number,
	holder: string,
	waitMs: number = MATCH_CLAIM_WAIT_MS,
	pollMs: number = MATCH_CLAIM_POLL_MS
): Promise<MatchClaim | null> {
	const until = Date.now() + waitMs;
	for (;;) {
		const claim = await claimMatch(redis, profileId, jobId, holder);
		if (claim) return claim;
		if (Date.now() + pollMs > until) return null;
		await new Promise((resolve) => setTimeout(resolve, pollMs));
	}
}

/**
 * Whether a scoring of the pair finished at or after `sinceMs`.
 *
 * False when Redis cannot be asked, so the caller scores: see claimMatch.
 */
export async function scoredSince(
	redis: ClaimRedis,
	profileId: number,
	jobId: number,
	sinceMs: number
): Promise<boolean> {
	try {
		const at = Number(await redis.get(pairKey(SCORED_PREFIX, profileId, jobId)));
		return Number.isFinite(at) && at > 0 && at >= sinceMs;
	} catch {
		return false;
	}
}

/** What a match row says about whether the pair still wants a scoring. */
export interface StoredMatch {
	score: number;
	skip_reason: string | null;
	rescore_requested_at: Date | string | null;
}

/**
 * Whether the loop should score a pair it listed a moment ago: only if there
 * is still no row, or a re-score is still flagged. The queue may have scored
 * it between the loop's query and its claim.
 */
export function stillWantsScoring(row: StoredMatch | null | undefined): boolean {
	return !row || row.rescore_requested_at !== null;
}

/**
 * Whether a queue job already has its answer in the stored row, so that it
 * returns that score and makes no model call.
 *
 * Never while a re-score is flagged: the row is known to be stale. Otherwise:
 *
 * - a job the **system** queued (an import) wants a first score, and any row
 *   is one;
 * - a job a **person** asked for wants a score made after they asked, which
 *   the scored mark answers. A row from last week does not count: the button
 *   promises a new number.
 */
export function answeredAlready(
	row: StoredMatch | null | undefined,
	triggeredBy: 'user' | 'system',
	scoredSinceRequest: boolean
): boolean {
	if (!row || row.rescore_requested_at !== null) return false;
	return triggeredBy === 'system' || scoredSinceRequest;
}
