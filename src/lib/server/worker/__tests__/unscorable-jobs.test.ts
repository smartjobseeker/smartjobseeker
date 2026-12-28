/** A posting that can't be scored stops costing the account after a few tries a day. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ hashes: new Map<string, Map<string, number>>(), down: false }));
vi.mock('#lib/server/queue/redis-fail-open.ts', () => {
	const redis = {
		hgetall: async (key: string) =>
			Object.fromEntries([...(store.hashes.get(key) ?? [])].map(([id, n]) => [id, String(n)])),
		multi: () => {
			const chain = {
				hincrby: (key: string, id: string, by: number) => {
					const hash = store.hashes.get(key) ?? new Map<string, number>();
					hash.set(id, (hash.get(id) ?? 0) + by);
					store.hashes.set(key, hash);
					return chain;
				},
				expire: () => chain,
				exec: async () => []
			};
			return chain;
		}
	};
	return {
		failOpen: async (_what: string, _fallback: string, run: (client: unknown) => unknown) =>
			store.down ? null : await run(redis)
	};
});

import { noteUnscorable, unscorableJobIds, wasBilled } from '../unscorable-jobs';

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00Z') });
	store.hashes.clear();
	store.down = false;
});
afterEach(() => vi.useRealTimers());

it('leaves a job out once it had its tries, for that profile and that day', async () => {
	await noteUnscorable(1, 50);
	await noteUnscorable(1, 50);
	await noteUnscorable(1, 51);
	expect(await unscorableJobIds(1)).toEqual([]);
	await noteUnscorable(1, 50);
	expect(await unscorableJobIds(1)).toEqual([50]);
	expect(await unscorableJobIds(2)).toEqual([]);

	vi.setSystemTime(new Date('2026-12-28T23:30:00Z'));
	expect(await unscorableJobIds(1)).toEqual([50]);
	vi.setSystemTime(new Date('2026-12-29T00:30:00Z'));
	expect(await unscorableJobIds(1)).toEqual([]);
});

it('goes on without Redis', async () => {
	store.down = true;
	await noteUnscorable(1, 50);
	expect(await unscorableJobIds(1)).toEqual([]);
});

it('counts a failure the provider billed, however deep it is, and no outage', () => {
	const billed = Object.assign(new Error('cut off'), {
		failedAttempts: [{ provider: 'groq', model: 'm', usage: { totalTokens: 10 } }]
	});
	expect(wasBilled(billed)).toBe(true);
	expect(
		wasBilled(new Error('not scored', { cause: new Error('skills', { cause: billed }) }))
	).toBe(true);
	expect(wasBilled(new Error('not scored', { cause: new Error('503') }))).toBe(false);
});
