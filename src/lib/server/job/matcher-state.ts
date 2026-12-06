/**
 * Matcher State - Shared state between worker and app via Redis
 *
 * The worker writes matcher state (currently processing job, cycle info)
 * and the app reads it to display progress in the dashboard.
 *
 * State is stored per-profile so multiple profiles can be tracked independently.
 * A global heartbeat key indicates whether the matcher worker is alive.
 *
 * NOTE: Uses relative imports so this works from both SvelteKit ($lib) and the worker.
 */

import { getRedisClient } from '../queue/redis.js';

const MATCHER_STATE_PREFIX = 'matcher:state:';
const MATCHER_STATE_TTL = 120; // seconds — auto-expire if worker dies
const MATCHER_HEARTBEAT_KEY = 'matcher:heartbeat';
const MATCHER_HEARTBEAT_TTL = 120; // seconds
/** The same beat, kept for a day, so the watchdog can say how long ago it was. */
const MATCHER_LAST_BEAT_KEY = 'matcher:last-beat';
const MATCHER_LAST_BEAT_TTL = 24 * 60 * 60; // seconds

export interface MatcherError {
	jobId: number;
	jobTitle: string;
	message: string;
	timestamp: string;
}

/**
 * Why the matcher is deliberately not working on a profile.
 *
 * Without this, a back-off is indistinguishable from a dead worker: the cycle
 * returns before writing any state, the key expires on its 120s TTL, and the
 * dashboard shows a profile that simply stopped. The pause is a decision, so
 * it should read as one.
 */
export interface MatcherBackoffState {
	/** ISO timestamp the pause lifts at. Null while only jobs are benched. */
	until: string | null;
	/** The provider failure that caused the pause, as reported. */
	reason: string | null;
	/** Jobs currently left out of the batch for failing repeatedly. */
	benchedJobs: number;
}

export interface MatcherState {
	/** Whether the matcher loop is actively running */
	active: boolean;
	/** Profile ID being matched */
	profileId: number | null;
	/** Currently processing job ID (null if idle between cycles) */
	currentJobId: number | null;
	/** Currently processing job title */
	currentJobTitle: string | null;
	/** Number of jobs processed in the current cycle */
	cycleProcessed: number;
	/** Total jobs in the current cycle batch */
	cycleBatchSize: number;
	/** Total cycles completed */
	totalCycles: number;
	/** Total jobs matched across all cycles */
	totalMatched: number;
	/** Total jobs failed across all cycles */
	totalFailed: number;
	/** Recent errors (last 50) */
	recentErrors: MatcherError[];
	/**
	 * Present while the matcher is holding back on this profile. Optional
	 * rather than required so a state written by a worker from before this
	 * field existed still parses during a rolling deploy.
	 */
	backoff?: MatcherBackoffState | null;
	/** Timestamp of last update */
	lastUpdated: string;
}

function matcherStateKey(profileId: number): string {
	return `${MATCHER_STATE_PREFIX}${profileId}`;
}

/**
 * Write matcher state to Redis for a specific profile (called from worker)
 */
export async function setMatcherState(profileId: number, state: MatcherState): Promise<void> {
	const redis = getRedisClient();
	await redis.set(matcherStateKey(profileId), JSON.stringify(state), 'EX', MATCHER_STATE_TTL);
}

/**
 * Read matcher state from Redis for a specific profile (called from app API)
 */
export async function getMatcherState(profileId: number): Promise<MatcherState | null> {
	const redis = getRedisClient();
	const data = await redis.get(matcherStateKey(profileId));
	if (!data) return null;
	try {
		return JSON.parse(data) as MatcherState;
	} catch {
		return null;
	}
}

/**
 * Clear matcher state for a specific profile
 */
export async function clearMatcherState(profileId: number): Promise<void> {
	const redis = getRedisClient();
	await redis.del(matcherStateKey(profileId));
}

/**
 * Clear all matcher state keys (called on worker shutdown)
 */
export async function clearAllMatcherStates(): Promise<void> {
	const redis = getRedisClient();
	let cursor = '0';
	do {
		const [nextCursor, keys] = await redis.scan(
			cursor,
			'MATCH',
			`${MATCHER_STATE_PREFIX}*`,
			'COUNT',
			100
		);
		cursor = nextCursor;
		if (keys.length > 0) {
			await redis.del(...keys);
		}
	} while (cursor !== '0');
}

/**
 * Get matcher state for all profiles (for admin dashboard)
 */
export async function getAllMatcherStates(): Promise<MatcherState[]> {
	const redis = getRedisClient();
	const states: MatcherState[] = [];
	let cursor = '0';
	do {
		const [nextCursor, keys] = await redis.scan(
			cursor,
			'MATCH',
			`${MATCHER_STATE_PREFIX}*`,
			'COUNT',
			100
		);
		cursor = nextCursor;
		if (keys.length > 0) {
			const values = await redis.mget(...keys);
			for (const val of values) {
				if (val) {
					try {
						states.push(JSON.parse(val) as MatcherState);
					} catch {
						// skip malformed entries
					}
				}
			}
		}
	} while (cursor !== '0');
	return states;
}

/**
 * Update matcher heartbeat. The worker calls it at the start of a cycle and
 * again before each profile and each job, so a long pass over a backlog keeps
 * beating: once a cycle it used to read as dead two minutes into any pass that
 * took longer.
 */
export async function setMatcherHeartbeat(): Promise<void> {
	const redis = getRedisClient();
	const now = Date.now().toString();
	await redis.set(MATCHER_HEARTBEAT_KEY, now, 'EX', MATCHER_HEARTBEAT_TTL);
	await redis.set(MATCHER_LAST_BEAT_KEY, now, 'EX', MATCHER_LAST_BEAT_TTL);
}

/**
 * Milliseconds since the matcher loop last beat, or null when there is no beat
 * on record (none in the last day, or Redis was emptied).
 */
export async function matcherLastBeatAgeMs(now: number = Date.now()): Promise<number | null> {
	const val = await getRedisClient().get(MATCHER_LAST_BEAT_KEY);
	const at = val === null ? NaN : Number(val);
	return Number.isFinite(at) ? Math.max(0, now - at) : null;
}

/**
 * Check if the matcher worker is alive (heartbeat within TTL)
 */
export async function isMatcherAlive(): Promise<boolean> {
	const redis = getRedisClient();
	const val = await redis.get(MATCHER_HEARTBEAT_KEY);
	return val !== null;
}
