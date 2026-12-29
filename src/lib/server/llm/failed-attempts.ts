/**
 * The attempts of a call that came to nothing and were paid for all the same.
 *
 * A provider bills an answer that was cut off or does not fit its schema like
 * any other, and a retry pays again. Those used to count for nobody, so one
 * account could spend the whole instance's day (spend-limit.ts) without its
 * credits moving (SEC-010). They cost the account no credits: they count
 * against a small daily limit of their own (billing/credits.ts), and past it the
 * account's model calls wait until 00:00 UTC. Charging them closed the hole
 * too, but had honest accounts pay for answers they never got (decided
 * 2026-12-28). Only an attempt that reported what it used counts: one the
 * provider refused or never answered reported nothing, and a provider's outage
 * is not the account's.
 */

import { countFailedCredits, tokensToCost } from '#lib/server/billing/credits.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import type { FailedAttempt } from './langchain/types.js';

/** The failed attempts a call's result or its error carries. */
export function failedAttemptsOf(outcome: unknown): FailedAttempt[] {
	const attempts = (outcome as { failedAttempts?: FailedAttempt[] } | null)?.failedAttempts;
	return Array.isArray(attempts) ? attempts : [];
}

/**
 * Count the failed attempts of a call against `userId`'s daily limit for them,
 * given its result or the error it threw. Answers the credits counted, which
 * were not charged. Never throws: the caller has an answer or an error of its
 * own to hand on.
 */
export async function countFailedAttempts(
	userId: string | null,
	outcome: unknown,
	promptKey: string | null | undefined
): Promise<number> {
	if (!userId) return 0;
	let counted = 0;
	for (const { provider, model, usage } of failedAttemptsOf(outcome)) {
		const credits = tokensToCost(usage.totalTokens, provider, model);
		if (credits <= 0) continue;
		try {
			await countFailedCredits(userId, credits);
			counted += credits;
		} catch (error) {
			errorTracker.logWarning('Could not count a failed model call for its user', {
				operation: 'countFailedAttempts',
				metadata: {
					userId,
					promptKey,
					credits,
					error: error instanceof Error ? error.message : String(error)
				}
			});
		}
	}
	return counted;
}
