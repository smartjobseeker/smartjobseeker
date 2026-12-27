/**
 * A place held on an account's credits while a model call it pays for runs.
 *
 * A call is charged after it answers, from a balance read before it started, so
 * requests sent together all read the same balance and all pass. This counts
 * the calls an account has running, and refuses one more when the credits left
 * would not cover those before it (SEC-023).
 *
 * A call with no other beside it is never refused here: whether an account may
 * start at all is asked by its caller (`requireCredits`, `spendBlock`).
 *
 * The count is a Redis sorted set per account, shared by the app and the
 * worker, and fails open like the day counters: with no Redis the calls run,
 * and what they overspend comes off the next period.
 */

import { randomUUID } from 'node:crypto';
import { getBalance } from '#lib/server/billing/credits.ts';
import { failOpen } from '#lib/server/queue/redis-fail-open.ts';

/** What one running call is taken to cost: what the writing routes ask for. */
export const HOLD_CREDITS = 5;

/** After this a hold is left over from a process that died, and is dropped. */
const HOLD_TTL_MS = 10 * 60 * 1000;

const TOO_MANY_AT_ONCE =
	'Too much is running at once for the credits you have left. Wait for it to finish and try again.';

export class CreditHoldError extends Error {
	constructor() {
		super(TOO_MANY_AT_ONCE);
		this.name = 'CreditHoldError';
	}
}

/**
 * Run `call`, its charge included, with a hold on `userId`'s credits. Throws
 * CreditHoldError, before `call` starts, when the calls already running may use
 * up what is left. `userId` null holds nothing: the house pays, or nobody.
 */
export async function withCreditHold<T>(userId: string | null, call: () => Promise<T>): Promise<T> {
	if (!userId) return call();

	const key = `credit-holds:${userId}`;
	const id = randomUUID();
	const now = Date.now();
	// One transaction, so of two calls that start together one counts the other.
	const running = await failOpen('[Credit hold] add', 'running without a hold', (client) =>
		client
			.multi()
			.zremrangebyscore(key, 0, now - HOLD_TTL_MS)
			.zadd(key, now, id)
			.zcard(key)
			.pexpire(key, HOLD_TTL_MS)
			.exec()
			.then((replies) => Number(replies?.[2]?.[1]))
	);

	try {
		// The balance is read after the hold is in: a call that has finished since
		// is then either still counted or already charged.
		if (running !== null && running > 1) {
			const { available } = await getBalance(userId);
			if (available <= (running - 1) * HOLD_CREDITS) throw new CreditHoldError();
		}
		return await call();
	} finally {
		await failOpen('[Credit hold] remove', 'leaving it to expire', (client) =>
			client.zrem(key, id)
		);
	}
}
