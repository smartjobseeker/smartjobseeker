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

import { countFailedCredits, countHouseCall, tokensToCost } from '#lib/server/billing/credits.ts';
import { estimateProviderCostUsd } from '#lib/server/billing/provider-costs.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import { isBackgroundWork } from './background-work';
import type { FailedAttempt } from './langchain/types.js';

/** The failed attempts a call's error carries. */
export function failedAttemptsOf(error: unknown): FailedAttempt[] {
	const attempts = (error as { failedAttempts?: FailedAttempt[] } | null)?.failedAttempts;
	return Array.isArray(attempts) ? attempts : [];
}

/**
 * The `onFailedAttempt` of a call `userId` pays for (ChatCompletionOptions):
 * counts each failed attempt against their daily limit when it happens, and
 * answers whether the call has to stop there. Counted only once a call had ended,
 * calls sent together all ran out their retries on a count that stood at zero
 * (SEC-090).
 *
 * `userId` null counts for nobody. With `onTheHouse` the call is ours to pay: it
 * counts where such calls do (`countHouseCall`) and stops at nothing, since how often
 * one is tried has a limit of its own. Never throws: the call has an error of its own
 * to hand on.
 */
export function failedAttemptCounter(
	userId: string | null,
	promptKey: string | null | undefined,
	{ onTheHouse = false }: { onTheHouse?: boolean } = {}
): ((attempt: FailedAttempt) => Promise<boolean>) | undefined {
	if (!userId) return undefined;
	return async ({ provider, model, usage }) => {
		const credits = tokensToCost(usage, provider, model);
		if (credits <= 0) return false;
		const costUsd = estimateProviderCostUsd(
			provider,
			model,
			usage.inputTokens,
			usage.outputTokens,
			usage.cachedInputTokens,
			usage.reasoningTokens
		);
		try {
			if (onTheHouse) {
				await countHouseCall(userId, costUsd);
				return false;
			}
			return await countFailedCredits(userId, credits, {
				background: isBackgroundWork(),
				costUsd
			});
		} catch (error) {
			errorTracker.logWarning('Could not count a failed model call for its user', {
				operation: 'failedAttemptCounter',
				metadata: {
					userId,
					promptKey,
					credits,
					error: error instanceof Error ? error.message : String(error)
				}
			});
			return false;
		}
	};
}
