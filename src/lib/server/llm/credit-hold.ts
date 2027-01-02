/**
 * A place held on an account's credits while a model call it pays for runs.
 *
 * A call is charged after it answers, from a balance read before it started, so
 * requests sent together all read the same balance and all pass. This lines an
 * account's calls up, and one whose credits may be used up by those before it
 * waits for them to finish (SEC-023). It is refused when they did use them up,
 * or when the wait gets too long. However many credits there are, no more than
 * eleven of its calls run at once: what a call costs when it fails is known only
 * once it did, and by then every call beside it has started (SEC-090).
 *
 * A call with no other before it is refused here for the free plan's share only: whether an account may
 * start at all is asked by its caller (`requireCredits`, `spendBlock`).
 *
 * A free account's call then also holds a part of what all free accounts may
 * spend in a day (`holdFreePlanShare`), since many accounts can start one each
 * (SEC-135).
 *
 * The line is a Redis sorted set per account, shared by the app and the
 * worker, and fails open like the day counters: with no Redis the calls run,
 * and what they overspend comes off the next period.
 */

import { randomUUID } from 'node:crypto';
import { getBalance, holdFreePlanShare } from '#lib/server/billing/credits.ts';
import { failOpen } from '#lib/server/queue/redis-fail-open.ts';
import { isBackgroundWork } from './background-work';

/** What one running call is taken to cost: what the writing routes ask for. */
export const HOLD_CREDITS = 5;

/** After this a hold is left over from a process that died, and is dropped. */
const HOLD_TTL_MS = 10 * 60 * 1000;

/** How long a call waits for those before it, and how often it looks. */
const MAX_WAIT_MS = 20_000;
const POLL_MS = 500;

/**
 * With more calls than this before it, a call waits whatever the credits left,
 * and is refused rather than left waiting when those are short as well.
 */
export const MAX_AHEAD = 10;

/**
 * Join the line and say how many are before you. On Redis's own clock and in
 * one step, so nobody who joins later is ever put in front.
 */
const JOIN = `
local t = redis.call('TIME')
local now = t[1] * 1000000 + t[2]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ARGV[2] * 1000)
redis.call('ZADD', KEYS[1], now, ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return redis.call('ZRANK', KEYS[1], ARGV[1])`;

const TOO_MANY_AT_ONCE =
	'Too much is running at once for the credits you have left. Wait for it to finish and try again.';

const FREE_PLAN_BUSY =
	'The free plan is very busy right now. Wait a minute and try again. Your credits are untouched.';

export class CreditHoldError extends Error {
	constructor(message = TOO_MANY_AT_ONCE) {
		super(message);
		this.name = 'CreditHoldError';
	}
}

/**
 * Run `call`, its charge included, with a hold on `userId`'s credits, after a
 * wait when the calls before it may use up what is left. Throws
 * CreditHoldError, before `call` starts, when no credits came free for it.
 * `userId` null holds nothing: the house pays, or nobody.
 */
export async function withCreditHold<T>(userId: string | null, call: () => Promise<T>): Promise<T> {
	if (!userId) return call();

	const key = `credit-holds:${userId}`;
	const id = randomUUID();
	const ahead = await failOpen('[Credit hold] add', 'running without a hold', async (client) =>
		Number(await client.eval(JOIN, 1, key, id, HOLD_TTL_MS))
	);

	try {
		if (ahead) await waitForCredits(userId, key, id, ahead);
		const release = await holdFreePlanShare(userId);
		if (!release) throw new CreditHoldError(FREE_PLAN_BUSY);
		try {
			return await call();
		} finally {
			await release();
		}
	} finally {
		await failOpen('[Credit hold] remove', 'leaving it to expire', (client) =>
			client.zrem(key, id)
		);
	}
}

/** Returns once few enough calls are before this one, and the credits left cover them. */
async function waitForCredits(
	userId: string,
	key: string,
	id: string,
	ahead: number
): Promise<void> {
	const deadline = Date.now() + MAX_WAIT_MS;
	for (;;) {
		// Read after the place in line: a call that left it since is charged by now.
		const { available } = await getBalance(userId, { background: isBackgroundWork() });
		const covered = available > ahead * HOLD_CREDITS;
		if (covered && ahead <= MAX_AHEAD) return;
		if (available <= 0 || (!covered && ahead > MAX_AHEAD) || Date.now() >= deadline) {
			throw new CreditHoldError();
		}
		// The balance takes several queries, so it is read again only when a call
		// before this one is done.
		let rank: number | null;
		do {
			await new Promise((resolve) => setTimeout(resolve, POLL_MS));
			rank = await failOpen('[Credit hold] look', 'running without a hold', (client) =>
				client.zrank(key, id)
			);
			if (rank === null) return;
		} while (rank === ahead && Date.now() < deadline);
		ahead = rank;
	}
}
