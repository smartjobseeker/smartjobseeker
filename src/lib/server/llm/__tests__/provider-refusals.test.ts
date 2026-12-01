/**
 * The record of billing refusals the watchdog reads: what it keeps, what it
 * lets age out, and what a Redis that cannot answer does.
 *
 * Redis is an in-memory hash behind the real `failOpen` signature.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { hash, redisDown } = vi.hoisted(() => ({
	hash: new Map<string, string>(),
	redisDown: { value: false }
}));

vi.mock('../../queue/redis-fail-open.js', () => {
	const client = {
		multi() {
			const ops: Array<() => void> = [];
			const chain = {
				hset(_key: string, field: string, value: string) {
					ops.push(() => hash.set(field, value));
					return chain;
				},
				expire() {
					return chain;
				},
				exec: async () => ops.map((op) => op())
			};
			return chain;
		},
		hgetall: async () => Object.fromEntries(hash)
	};
	return {
		failOpen: async (_what: string, _fallback: string, run: (c: typeof client) => unknown) =>
			redisDown.value ? null : run(client)
	};
});

import { recentProviderRefusals, recordProviderRefusal } from '../provider-refusals';

const MIN = 60_000;

describe('provider refusals', () => {
	beforeEach(() => {
		hash.clear();
		redisDown.value = false;
	});

	it('keeps the latest refusal per provider', async () => {
		await recordProviderRefusal('groq', 'first', 1_000);
		await recordProviderRefusal('groq', 'second', 2_000);
		await recordProviderRefusal('gemini', 'spending cap', 2_000);

		expect(await recentProviderRefusals(15 * MIN, 3_000)).toEqual([
			{ provider: 'gemini', message: 'spending cap', at: 2_000 },
			{ provider: 'groq', message: 'second', at: 2_000 }
		]);
	});

	it('lets a refusal outside the window age out', async () => {
		await recordProviderRefusal('groq', 'old', 0);
		expect(await recentProviderRefusals(15 * MIN, 16 * MIN)).toEqual([]);
	});

	it('trims a long provider message', async () => {
		await recordProviderRefusal('groq', 'x'.repeat(1000), 0);
		const [r] = await recentProviderRefusals(MIN, 0);
		expect(r.message).toHaveLength(300);
	});

	it('skips a field it cannot parse', async () => {
		hash.set('groq', 'not json');
		expect(await recentProviderRefusals(MIN, 0)).toEqual([]);
	});

	it('records and reports nothing when Redis is down, without throwing', async () => {
		redisDown.value = true;
		await expect(recordProviderRefusal('groq', 'blocked', 0)).resolves.toBeUndefined();
		expect(await recentProviderRefusals(MIN, 0)).toEqual([]);
	});
});
