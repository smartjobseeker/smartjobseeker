/**
 * Room under a limit a day for work whose cost is known only once it is done.
 *
 * Read before the work and counted after it, a limit lets through everything that
 * starts together (SEC-135). So each piece of work holds what it may cost at most
 * while it runs, and new work starts only when what was counted and what is held
 * together stay under the limit. Work that runs alone is refused by the count
 * only, whatever it may cost, so a day can end one call over and no more.
 *
 * The holds are a Redis sorted set beside the count, by the time they were made,
 * shared by the app and the worker. Both keys are read and the hold is made in
 * one step. It fails open like the counts themselves.
 *
 * NOTE: relative import of the Redis helpers, for the reason given in
 * queue/redis.ts: this module is loaded from both SvelteKit and the worker.
 */

import { randomUUID } from 'node:crypto';
import { failOpen } from './redis-fail-open.js';

/** After this a hold is left over from a process that died, and is dropped. */
const HOLD_TTL_MS = 10 * 60 * 1000;

/**
 * KEYS: the count, the holds. ARGV: this hold, its time to live, the limit.
 * A hold's name ends in what it holds. Answers 'spent', 'busy' or 'held', and
 * the count.
 */
const TAKE = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - ARGV[2])
local count = tonumber(redis.call('GET', KEYS[1]) or '0') or 0
local limit = tonumber(ARGV[3])
if count >= limit then return {'spent', tostring(count)} end
local sum = count
for _, hold in ipairs(redis.call('ZRANGE', KEYS[2], 0, -1)) do
  sum = sum + tonumber(string.match(hold, ':(%d+)$'))
end
if sum >= limit then return {'busy', tostring(count)} end
redis.call('ZADD', KEYS[2], now, ARGV[1])
redis.call('PEXPIRE', KEYS[2], ARGV[2])
return {'held', tostring(count)}`;

export interface DayRoom {
	/** `spent`: the count is at the limit. `busy`: it is once what runs now is done. */
	state: 'held' | 'spent' | 'busy';
	count: number;
	/** Give the room back, after the real cost was counted. Never throws. */
	release: () => Promise<void>;
}

/** All numbers in the unit of the count, which is whole. */
export async function takeDayRoom(opts: {
	countKey: string;
	holdsKey: string;
	limit: number;
	cost: number;
}): Promise<DayRoom> {
	const { countKey, holdsKey, limit } = opts;
	const hold = `${randomUUID()}:${Math.max(0, Math.ceil(opts.cost))}`;
	const answer = await failOpen('[Day room] take', 'running without a hold', async (client) => {
		const [state, count] = (await client.eval(
			TAKE,
			2,
			countKey,
			holdsKey,
			hold,
			HOLD_TTL_MS,
			limit
		)) as [DayRoom['state'], string];
		return { state, count: Number(count) };
	});
	return {
		state: answer?.state ?? 'held',
		count: answer?.count ?? 0,
		release: async () => {
			if (answer && answer.state !== 'held') return;
			// Also when Redis did not answer in time: it may have made the hold since.
			await failOpen('[Day room] release', 'leaving it to expire', (client) =>
				client.zrem(holdsKey, hold)
			);
		}
	};
}
