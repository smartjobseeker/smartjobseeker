/**
 * Day counters: one count per name per UTC day, and a Redis that cannot
 * answer reads as nothing counted. Redis is an in-memory fake behind the real
 * `failOpen` signature, as in the spend-limit tests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, ttls, redisDown } = vi.hoisted(() => ({
	store: new Map<string, number>(),
	ttls: new Map<string, number>(),
	redisDown: { value: false }
}));

vi.mock('../redis-fail-open.js', () => {
	const client = {
		get: async (key: string) => (store.has(key) ? String(store.get(key)) : null),
		multi() {
			const ops: Array<() => [null, number]> = [];
			const chain = {
				incrby(key: string, by: number) {
					ops.push(() => {
						store.set(key, (store.get(key) ?? 0) + by);
						return [null, store.get(key)!];
					});
					return chain;
				},
				expire(key: string, seconds: number) {
					ops.push(() => {
						ttls.set(key, seconds);
						return [null, 1];
					});
					return chain;
				},
				exec: async () => ops.map((op) => op())
			};
			return chain;
		}
	};
	return {
		failOpen: async (_what: string, _fallback: string, run: (c: typeof client) => unknown) =>
			redisDown.value ? null : run(client)
	};
});

import { addToDayCounter, nextUtcMidnight, readDayCounter } from '../day-counter';

const MORNING = new Date('2026-12-18T08:00:00Z');
const LATE = new Date('2026-12-18T23:59:59Z');
const NEXT_DAY = new Date('2026-12-19T00:00:00Z');

beforeEach(() => {
	store.clear();
	ttls.clear();
	redisDown.value = false;
});

describe('day counters', () => {
	it('adds up within a UTC day and starts again at midnight', async () => {
		expect(await addToDayCounter('credits:u1', 30, MORNING)).toBe(30);
		expect(await addToDayCounter('credits:u1', 12, LATE)).toBe(42);
		expect(await readDayCounter('credits:u1', LATE)).toBe(42);

		expect(await readDayCounter('credits:u1', NEXT_DAY)).toBe(0);
		expect(await addToDayCounter('credits:u1', 5, NEXT_DAY)).toBe(5);
	});

	it('keeps names apart', async () => {
		await addToDayCounter('credits:u1', 30, MORNING);
		expect(await readDayCounter('credits:u2', MORNING)).toBe(0);
	});

	it('lets a key outlive its day, so yesterday can still be read', async () => {
		await addToDayCounter('credits:u1', 1, MORNING);
		expect([...ttls.values()]).toEqual([2 * 86400]);
	});

	it('adds only whole positive amounts', async () => {
		expect(await addToDayCounter('credits:u1', 0, MORNING)).toBeNull();
		expect(await addToDayCounter('credits:u1', -3, MORNING)).toBeNull();
		expect(await addToDayCounter('credits:u1', 1.5, MORNING)).toBeNull();
		expect(store.size).toBe(0);
	});

	it('reads as nothing counted and drops the add when Redis cannot answer', async () => {
		await addToDayCounter('credits:u1', 30, MORNING);
		redisDown.value = true;

		expect(await readDayCounter('credits:u1', MORNING)).toBe(0);
		expect(await addToDayCounter('credits:u1', 5, MORNING)).toBeNull();

		redisDown.value = false;
		expect(await readDayCounter('credits:u1', MORNING)).toBe(30);
	});
});

describe('nextUtcMidnight', () => {
	it('is the start of the next UTC day', () => {
		expect(nextUtcMidnight(MORNING).toISOString()).toBe('2026-12-19T00:00:00.000Z');
		expect(nextUtcMidnight(LATE).toISOString()).toBe('2026-12-19T00:00:00.000Z');
		expect(nextUtcMidnight(NEXT_DAY).toISOString()).toBe('2026-12-20T00:00:00.000Z');
	});
});
