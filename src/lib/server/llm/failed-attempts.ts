/**
 * The attempts of a call that came to nothing and were paid for all the same.
 *
 * A provider bills an answer that was cut off or does not fit its schema like
 * any other, and a retry pays again. Those used to be charged to nobody, so one
 * account could spend the whole instance's day (spend-limit.ts) without its
 * credits moving (SEC-010). Only an attempt that reported what it used is
 * charged: one the provider refused or never answered reported nothing, and a
 * provider's outage is not the account's to pay.
 */

import { chargeCredits, tokensToCost } from '#lib/server/billing/credits.ts';
import { estimateProviderCostUsd } from '#lib/server/billing/provider-costs.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import type { FailedAttempt } from './langchain/types.js';

/** The failed attempts a call's result or its error carries. */
export function failedAttemptsOf(outcome: unknown): FailedAttempt[] {
	const attempts = (outcome as { failedAttempts?: FailedAttempt[] } | null)?.failedAttempts;
	return Array.isArray(attempts) ? attempts : [];
}

/**
 * Charge `userId` for the failed attempts of a call, given its result or the
 * error it threw. Answers the credits charged. Never throws: the caller has an
 * answer or an error of its own to hand on.
 */
export async function chargeFailedAttempts(
	userId: string | null,
	outcome: unknown,
	promptKey: string | null | undefined,
	metadata: Record<string, unknown> = {}
): Promise<number> {
	if (!userId) return 0;
	let charged = 0;
	for (const { provider, model, usage } of failedAttemptsOf(outcome)) {
		const credits = tokensToCost(usage.totalTokens, provider, model);
		if (credits <= 0) continue;
		try {
			await chargeCredits(
				userId,
				credits,
				'ai_generation',
				`${promptKey ?? 'unknown'}, failed attempt (${usage.totalTokens} tokens)`,
				{
					...metadata,
					promptKey,
					failed: true,
					tokens: usage,
					provider,
					model,
					providerCostUsd: estimateProviderCostUsd(
						provider,
						model,
						usage.inputTokens,
						usage.outputTokens,
						usage.cachedInputTokens,
						usage.reasoningTokens
					)
				}
			);
			charged += credits;
		} catch (error) {
			errorTracker.logWarning('Could not charge a failed model call to its user', {
				operation: 'chargeFailedAttempts',
				metadata: {
					userId,
					promptKey,
					credits,
					error: error instanceof Error ? error.message : String(error)
				}
			});
		}
	}
	return charged;
}
