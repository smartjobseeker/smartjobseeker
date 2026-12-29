/**
 * Model calls that charge the tokens they spend to the user they spend them
 * for.
 *
 * Every token a call spends is charged to the user it was spent for (decided
 * 2026-09-25, planning/LANGFUSE.md, change 2). `createAndGenerateAiChat`,
 * `generateAiChatResponse` and the resume parser charge their own; this is for
 * the calls that go straight to the model, which until then charged nobody:
 * auto-translate, the verification-email parser and the scraper's helpers.
 */

import { chargeCredits, tokensToCost } from '#lib/server/billing/credits.ts';
import { estimateProviderCostUsd } from '#lib/server/billing/provider-costs.ts';
import { config } from '#lib/server/config.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import { countFailedAttempts } from './failed-attempts';
import {
	completionOutput,
	generateChatCompletionTracked,
	type ChatCompletionOptions,
	type ChatMessage,
	type CompletionResult,
	type StructuredOutputConfig
} from './langchain.js';

/**
 * `generateChatCompletion`, with the tokens the call spent charged to `userId`.
 *
 * `userId` null charges nobody: a call made on no user's behalf, such as a dev
 * script or a probe outside a run.
 *
 * The charge is made as soon as the call returns and before its output is
 * parsed, as the resume parser does: the provider bills an answer the caller
 * then rejects exactly like one it keeps. The attempts that failed before the
 * answer, or instead of one, are not charged: they count against the account's
 * daily limit for failed calls when they reported what they used
 * (failed-attempts.ts). A response-cache hit spent nothing and charges nothing.
 * A charge that fails is logged, never thrown: the work is done by then, and
 * losing it over a ledger write helps nobody.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as generateChatCompletion
export async function generateChatCompletionCharged<T = any>(
	userId: string | null,
	messages: ChatMessage[],
	options: ChatCompletionOptions & { structuredOutput: StructuredOutputConfig }
): Promise<T>;

export async function generateChatCompletionCharged(
	userId: string | null,
	messages: ChatMessage[],
	options?: ChatCompletionOptions
): Promise<string>;

export async function generateChatCompletionCharged(
	userId: string | null,
	messages: ChatMessage[],
	options: ChatCompletionOptions = {}
): Promise<string> {
	let result: CompletionResult;
	try {
		result = await generateChatCompletionTracked(messages, options);
	} catch (error) {
		await countFailedAttempts(userId, error, options.promptKey);
		throw error;
	}
	await countFailedAttempts(userId, result, options.promptKey);
	if (userId) await chargeCompletion(userId, result, options);
	return completionOutput(result, options);
}

async function chargeCompletion(
	userId: string,
	result: CompletionResult,
	options: ChatCompletionOptions
): Promise<void> {
	const usage = result.usage;
	if (!usage) return;
	// Priced as the model that answered: the fallback's, when it ran.
	const ranOn = result.fallbackUsed ?? {
		provider: options.provider || config.llmProvider,
		model: options.model ?? config.llmModel
	};
	const creditsCost = tokensToCost(usage.totalTokens, ranOn.provider, ranOn.model);
	if (creditsCost <= 0) return;
	const promptKey = options.promptKey ?? 'unknown';
	try {
		await chargeCredits(
			userId,
			creditsCost,
			'ai_generation',
			`${promptKey} (${usage.totalTokens} tokens)`,
			{
				promptKey,
				tokens: usage,
				provider: ranOn.provider,
				model: ranOn.model,
				providerCostUsd: estimateProviderCostUsd(
					ranOn.provider,
					ranOn.model,
					usage.inputTokens,
					usage.outputTokens,
					usage.cachedInputTokens,
					usage.reasoningTokens
				)
			}
		);
	} catch (error) {
		errorTracker.logWarning('Could not charge a model call to its user', {
			operation: 'generateChatCompletionCharged',
			metadata: {
				userId,
				promptKey,
				credits: creditsCost,
				error: error instanceof Error ? error.message : String(error)
			}
		});
	}
}
