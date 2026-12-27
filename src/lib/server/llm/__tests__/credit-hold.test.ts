/**
 * The hold a model call takes on its account's credits: calls sent together
 * must not all run on the balance they all read. Redis is an in-memory sorted
 * set behind the real `failOpen` signature.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sets, state } = vi.hoisted(() => ({
	sets: new Map<string, Map<string, number>>(),
	state: { redisDown: false, available: 0 }
}));

vi.mock('#lib/server/queue/redis-fail-open.ts', () => {
	const setOf = (key: string) => {
		if (!sets.has(key)) sets.set(key, new Map());
		return sets.get(key)!;
	};
	const client = {
		multi() {
			const ops: Array<() => number> = [];
			const chain = {
				zremrangebyscore(key: string, min: number, max: number) {
					ops.push(() => {
						for (const [id, score] of setOf(key)) {
							if (score >= min && score <= max) setOf(key).delete(id);
						}
						return 0;
					});
					return chain;
				},
				zadd(key: string, score: number, id: string) {
					ops.push(() => setOf(key).set(id, score).size);
					return chain;
				},
				zcard(key: string) {
					ops.push(() => setOf(key).size);
					return chain;
				},
				pexpire() {
					ops.push(() => 1);
					return chain;
				},
				exec: async () => ops.map((op) => [null, op()])
			};
			return chain;
		},
		zrem: async (key: string, id: string) => Number(setOf(key).delete(id))
	};
	return {
		failOpen: async (_what: string, _fallback: string, run: (c: typeof client) => unknown) =>
			state.redisDown ? null : run(client)
	};
});
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: state.available })
}));

import { CreditHoldError, HOLD_CREDITS, withCreditHold } from '../credit-hold';

/** Start `n` calls that all run until released; how many ran and were refused. */
async function burst(n: number, userId: string | null = 'u1') {
	let ran = 0;
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	const calls = Array.from({ length: n }, () =>
		withCreditHold(userId, async () => {
			ran++;
			await released;
		})
	);
	const settled = Promise.allSettled(calls);
	await new Promise((resolve) => setTimeout(resolve, 5));
	release();
	const refused = (await settled).filter(
		(r) => r.status === 'rejected' && r.reason instanceof CreditHoldError
	).length;
	return { ran, refused };
}

describe('withCreditHold', () => {
	beforeEach(() => {
		sets.clear();
		state.redisDown = false;
		state.available = 0;
	});

	it('runs one of a burst on the last credit', async () => {
		state.available = 1;
		expect(await burst(20)).toEqual({ ran: 1, refused: 19 });
	});

	it('runs as many as the credits left cover', async () => {
		state.available = 3 * HOLD_CREDITS;
		expect(await burst(20)).toEqual({ ran: 3, refused: 17 });
	});

	it('refuses nothing when the credits are there', async () => {
		state.available = 1000;
		expect(await burst(20)).toEqual({ ran: 20, refused: 0 });
	});

	it('never refuses a call that runs alone, and frees its place after', async () => {
		await withCreditHold('u1', async () => 'a');
		await expect(withCreditHold('u1', async () => 'b')).resolves.toBe('b');
	});

	it('frees the place of a call that failed', async () => {
		const failing = withCreditHold('u1', async () => {
			throw new Error('provider down');
		});
		await expect(failing).rejects.toThrow('provider down');
		await expect(withCreditHold('u1', async () => 'b')).resolves.toBe('b');
	});

	it('forgets a hold whose process died', async () => {
		sets.set('credit-holds:u1', new Map([['dead', Date.now() - 11 * 60 * 1000]]));
		await expect(withCreditHold('u1', async () => 'ran')).resolves.toBe('ran');
	});

	it('counts each account by itself, and holds nothing for the house', async () => {
		state.available = 1;
		const [one, two, house] = await Promise.all([burst(2, 'u1'), burst(2, 'u2'), burst(5, null)]);
		expect([one.ran, two.ran, house.ran]).toEqual([1, 1, 5]);
	});

	it('runs the calls when Redis cannot answer', async () => {
		state.redisDown = true;
		expect(await burst(5)).toEqual({ ran: 5, refused: 0 });
	});
});
