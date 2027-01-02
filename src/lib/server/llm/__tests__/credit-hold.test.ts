/**
 * The hold a model call takes on its account's credits: calls sent together
 * must not all run on the balance they all read. Redis is an in-memory sorted
 * set behind the real `failOpen` signature.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sets, state } = vi.hoisted(() => ({
	sets: new Map<string, Map<string, number>>(),
	state: { redisDown: false, available: 0, background: 0, balanceReads: 0, freeRoom: Infinity }
}));

vi.mock('#lib/server/queue/redis-fail-open.ts', () => {
	const setOf = (key: string) => {
		if (!sets.has(key)) sets.set(key, new Map());
		return sets.get(key)!;
	};
	let clock = 0;
	const client = {
		// JOIN: drop what is too old, take a place at the end, say who is before.
		eval: async (_script: string, _keys: number, key: string, id: string) => {
			setOf(key).set(id, ++clock);
			return client.rank(key, id);
		},
		rank: (key: string, id: string) => [...setOf(key).keys()].indexOf(id),
		zrank: async (key: string, id: string) => client.rank(key, id),
		zrem: async (key: string, id: string) => Number(setOf(key).delete(id))
	};
	return {
		failOpen: async (_what: string, _fallback: string, run: (c: typeof client) => unknown) =>
			state.redisDown ? null : run(client)
	};
});
vi.mock('#lib/server/billing/credits.ts', () => ({
	holdFreePlanShare: async () => {
		if (state.freeRoom <= 0) return null;
		state.freeRoom--;
		return async () => void state.freeRoom++;
	},
	getBalance: async (_userId: string, opts: { background?: boolean } = {}) => {
		state.balanceReads++;
		return { available: opts.background ? state.background : state.available };
	}
}));

import { asBackgroundWork } from '../background-work';
import { CreditHoldError, HOLD_CREDITS, MAX_AHEAD, withCreditHold } from '../credit-hold';

/** Start `n` calls that each take a second and cost `cost`. */
async function burst(n: number, { userId = 'u1' as string | null, cost = 0, takes = 1000 } = {}) {
	let running = 0;
	const seen = { ran: 0, atOnce: 0, refused: 0 };
	const calls = Array.from({ length: n }, () =>
		withCreditHold(userId, async () => {
			seen.ran++;
			seen.atOnce = Math.max(seen.atOnce, ++running);
			await new Promise((resolve) => setTimeout(resolve, takes));
			state.available = Math.max(0, state.available - cost);
			running--;
		}).catch((error) => {
			if (!(error instanceof CreditHoldError)) throw error;
			seen.refused++;
		})
	);
	await vi.runAllTimersAsync();
	await Promise.all(calls);
	return seen;
}

describe('withCreditHold', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		sets.clear();
		state.redisDown = false;
		state.available = 0;
		state.balanceReads = 0;
		state.freeRoom = Infinity;
	});
	afterEach(() => vi.useRealTimers());

	it('runs one of a burst on the last credit, and refuses the rest once it is spent', async () => {
		state.available = 1;
		expect(await burst(10, { cost: 1 })).toEqual({ ran: 1, atOnce: 1, refused: 9 });
	});

	it('lets calls wait their turn when the credits left cover fewer at once', async () => {
		state.available = 2 * HOLD_CREDITS;
		expect(await burst(6, { cost: 1 })).toEqual({ ran: 6, atOnce: 2, refused: 0 });
	});

	it('reads the balance again only when a call before it is done', async () => {
		state.available = 1;
		await burst(2, { takes: 10_000 });
		expect(state.balanceReads).toBe(2);
	});

	it('holds nobody up when the credits are there', async () => {
		state.available = 1000;
		expect(await burst(MAX_AHEAD + 1)).toEqual({ ran: 11, atOnce: 11, refused: 0 });
	});

	// SEC-090: what failed is counted while the calls run, so they must not all start at once.
	it('runs no more than eleven at once however many credits there are', async () => {
		state.available = 100_000;
		expect(await burst(30)).toEqual({ ran: 30, atOnce: MAX_AHEAD + 1, refused: 0 });
	});

	it('refuses those still waiting when the calls before them used up the day', async () => {
		state.available = 1000;
		expect(await burst(30, { cost: 100 })).toEqual({ ran: 11, atOnce: 11, refused: 19 });
	});

	it('asks for the balance of the kind of work it holds for', async () => {
		state.available = 1000;
		state.background = 0;
		void withCreditHold('u1', () => new Promise(() => {}));
		await expect(withCreditHold('u1', async () => 'letter')).resolves.toBe('letter');
		await expect(
			asBackgroundWork(() => withCreditHold('u1', async () => 'match'))
		).rejects.toBeInstanceOf(CreditHoldError);
	});

	it('gives up on a wait that takes too long, and on a line that is too long', async () => {
		state.available = 1;
		expect(await burst(2, { takes: 120_000 })).toEqual({ ran: 1, atOnce: 1, refused: 1 });
		const { refused } = await burst(30, { takes: 1 });
		expect(refused).toBe(19);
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

	it('counts each account by itself, and holds nothing for the house', async () => {
		state.available = 1;
		void withCreditHold('u1', () => new Promise(() => {}));
		await expect(withCreditHold('u2', async () => 'b')).resolves.toBe('b');
		expect((await burst(5, { userId: null })).atOnce).toBe(5);
	});

	it('runs the calls when Redis cannot answer', async () => {
		state.redisDown = true;
		expect(await burst(5)).toEqual({ ran: 5, atOnce: 5, refused: 0 });
	});

	// SEC-135: many accounts that each start a call.
	it('runs no more calls of free accounts than their share of the day has room for', async () => {
		state.freeRoom = 2;
		state.available = 1000;
		const bursts = ['u1', 'u2', 'u3'].map((userId) =>
			withCreditHold(userId, () => new Promise((r) => setTimeout(r, 1000)))
		);
		const ends = Promise.allSettled(bursts);
		await vi.runAllTimersAsync();
		const refused = (await ends).filter((r) => r.status === 'rejected');
		expect(refused).toHaveLength(1);
		expect(refused[0].reason).toBeInstanceOf(CreditHoldError);
		expect(refused[0].reason.message).toMatch(/free plan is very busy/);
		// All let go again, and the refused one left its account's line.
		expect(state.freeRoom).toBe(2);
		expect([...sets.values()].every((line) => line.size === 0)).toBe(true);
	});
});
