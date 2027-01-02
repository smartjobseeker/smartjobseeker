/**
 * Counters that start again at 00:00 UTC, kept in Redis and shared by the app
 * and the worker. For limits that apply a day at a time, such as a hosted
 * instance's daily cap on what one account can use (its billing overlay).
 *
 * Like the daily spend tally (llm/spend-limit.ts) they fail open: a Redis that
 * cannot answer reads as nothing counted and drops the add, because a Redis
 * outage must not stop the work they count.
 *
 * NOTE: relative import of the Redis helpers, for the reason given in
 * queue/redis.ts: this module is loaded from both SvelteKit and the worker.
 */

import { takeDayRoom, type DayRoom } from './day-room.js';
import { failOpen } from './redis-fail-open.js';

const KEY_PREFIX = 'day:';

/** A day's key outlives the day by long enough to read yesterday's count. */
const KEY_TTL_SECONDS = 2 * 86400;

function dayKey(name: string, now: Date): string {
	return `${KEY_PREFIX}${name}:${now.toISOString().slice(0, 10)}`;
}

/** When today's counts start again: the next 00:00 UTC. */
export function nextUtcMidnight(now: Date = new Date()): Date {
	const next = new Date(now);
	next.setUTCHours(24, 0, 0, 0);
	return next;
}

/** What `name` has counted today, or 0 when Redis cannot say. */
export async function readDayCounter(name: string, now: Date = new Date()): Promise<number> {
	const raw = await failOpen('[Day counter] get', 'reading it as 0', (client) =>
		client.get(dayKey(name, now))
	);
	const value = raw === null ? 0 : Number(raw);
	return Number.isFinite(value) ? value : 0;
}

/**
 * Hold room for `cost` under `limit` in today's count for `name`, while the work
 * that is counted afterwards runs (day-room.ts).
 */
export async function holdInDayCounter(
	name: string,
	cost: number,
	limit: number,
	now: Date = new Date()
): Promise<DayRoom> {
	return takeDayRoom({
		countKey: dayKey(name, now),
		holdsKey: `${KEY_PREFIX}${name}:running`,
		limit,
		cost
	});
}

/**
 * Add `by` to today's count for `name` and return the new total, or null when
 * Redis cannot take it. Never throws.
 */
export async function addToDayCounter(
	name: string,
	by: number,
	now: Date = new Date()
): Promise<number | null> {
	if (!(by > 0) || !Number.isInteger(by)) return null;
	const key = dayKey(name, now);
	const total = await failOpen('[Day counter] incrby', 'dropping this add', (client) =>
		client
			.multi()
			.incrby(key, by)
			.expire(key, KEY_TTL_SECONDS)
			.exec()
			.then((replies) => Number(replies?.[0]?.[1]))
	);
	return total === null || !Number.isFinite(total) ? null : total;
}
