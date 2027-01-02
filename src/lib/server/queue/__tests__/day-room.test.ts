/**
 * Room under a limit a day, on a real Redis: the script is what makes reading the
 * count and taking the room one step. Skipped where no Redis answers (CI).
 */
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeDayRoom } from '../day-room';
import { getRedisClient } from '../redis';

// The test setup mocks it.
vi.unmock('ioredis');

const probe = new Redis({
	host: process.env.REDIS_HOST || 'localhost',
	port: parseInt(process.env.REDIS_PORT || '6379'),
	lazyConnect: true,
	retryStrategy: () => null
});
probe.on('error', () => {});
const up = await probe.connect().then(
	() => true,
	() => false
);

describe.skipIf(!up)('takeDayRoom', () => {
	const name = `test:day-room:${randomUUID()}`;
	const countKey = `${name}:count`;
	const holdsKey = `${name}:holds`;
	const take = (cost: number) => takeDayRoom({ countKey, holdsKey, limit: 100, cost });

	// The shared client connects on first use, and a call meanwhile fails open.
	beforeAll(async () => {
		await getRedisClient().ping();
	});
	beforeEach(async () => {
		await probe.del(countKey, holdsKey);
	});
	afterAll(async () => {
		await probe.del(countKey, holdsKey);
		probe.disconnect();
		getRedisClient().disconnect();
	});

	it('lets only as many of a burst start as the limit has room for', async () => {
		const states = (await Promise.all(Array.from({ length: 20 }, () => take(25)))).map(
			(room) => room.state
		);
		expect(states.filter((s) => s === 'held')).toHaveLength(4);
		expect(states.filter((s) => s === 'busy')).toHaveLength(16);
	});

	it('has the room again once the work is done', async () => {
		const room = await take(100);
		expect((await take(1)).state).toBe('busy');
		await room.release();
		expect((await take(1)).state).toBe('held');
	});

	it('leaves the holds of others alone when a refused one is released', async () => {
		await take(100);
		await (await take(1)).release();
		expect((await take(1)).state).toBe('busy');
	});

	it('goes by the count alone when nothing runs', async () => {
		await probe.set(countKey, 99);
		const alone = await take(5000);
		expect(alone).toMatchObject({ state: 'held', count: 99 });
		await alone.release();
		await probe.set(countKey, 100);
		expect(await take(0)).toMatchObject({ state: 'spent', count: 100 });
	});

	it('drops a hold that a dead process left', async () => {
		await probe.zadd(holdsKey, Date.now() - 11 * 60 * 1000, `${randomUUID()}:100`);
		expect((await take(1)).state).toBe('held');
		expect(await probe.zcard(holdsKey)).toBe(1);
		expect(await probe.pttl(holdsKey)).toBeGreaterThan(0);
	});
});
