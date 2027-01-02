/**
 * LangChain-based LLM utilities for chat completions
 * Supports multiple providers: Groq, Gemini (Google Generative AI), OpenAI, DeepSeek, and Cerebras
 */

import { llmCache } from './cache.js';
import { DailySpendLimitReached, holdDailySpend, mostItCosts, recordSpend } from './spend-limit.js';
import { callName, traceAttempt, traceLlmCall } from './trace';
import { DEFAULT_TEMPERATURE } from '#lib/server/ai-chat/prompt-templates.ts';
import { promptRef } from '#lib/server/ai-chat/prompt-registry.ts';
import { isSchemaEcho } from './schema-echo';
import { isRetryableError, withRetry } from '#lib/server/utils/retry.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import { config } from '#lib/server/config.ts';
import {
	LLMOutputValidationError,
	LLMQuotaExceededError,
	isFallbackEligible
} from './langchain/errors.js';
import type {
	ChatMessage,
	ChatCompletionOptions,
	CompletionResult,
	FailedAttempt,
	TokenUsage,
	StructuredOutputConfig
} from './langchain/types.js';
import { boundTools, generateWithLangChain } from './langchain/generate.js';

export {
	LLMError,
	LLMQuotaExceededError,
	LLMAuthenticationError,
	LLMRateLimitError,
	LLMOutputValidationError,
	LLM_OUTPUT_VALIDATION_PATTERNS,
	isLLMOutputValidationMessage,
	isFallbackEligible,
	parseRetryAfterSeconds
} from './langchain/errors.js';
export type {
	ToolDefinition,
	ToolCall,
	ChatMessage,
	StructuredOutputConfig,
	ChatCompletionOptions,
	TokenUsage,
	CompletionResult
} from './langchain/types.js';

/**
 * Note: jsonSchemaToZod() function has been removed.
 * Zod schemas are now defined directly in code at src/lib/server/schemas/ai-prompt-schemas.ts
 */

/**
 * Generate a cache key from messages and options
 */
function generateCacheKey(messages: ChatMessage[], options: ChatCompletionOptions): string {
	// `fallback` is excluded: it says what to do when the call FAILS, not what was
	// asked for. Including it would split the cache between callers that pass one
	// and callers that don't, and invalidate every entry written before it
	// existed. Dropping it leaves the key byte-identical for every existing
	// caller, because the remaining keys keep their insertion order.
	// `promptKey` and `promptFingerprint` are excluded for the same reason: they
	// name the call, they do not change what is asked. So is `onFailedAttempt`,
	// which counts what fails, and `cache`, which says
	// whether to look here at all: a call that passes `cache: true` shares its
	// entries with one that leaves it out.
	const cacheable = { ...options };
	delete cacheable.fallback;
	delete cacheable.promptKey;
	delete cacheable.promptFingerprint;
	delete cacheable.cache;
	delete cacheable.onFailedAttempt;
	return JSON.stringify({ messages, options: cacheable });
}

/**
 * The fallback to use, or undefined when there isn't a usable one: unset, or
 * pointing at the pair that just failed.
 *
 * Falling back to yourself is a fourth attempt wearing a disguise. It would
 * double the cost of every hard failure and change nothing about the outcome,
 * which is why the identical-pair case is dropped here rather than left to each
 * caller to remember.
 */
function usableFallback(
	fallback: ChatCompletionOptions['fallback'],
	primaryProvider: string,
	primaryModel: string
): { provider: string; model: string } | undefined {
	if (!fallback?.provider || !fallback.model) return undefined;
	if (fallback.provider === primaryProvider && fallback.model === primaryModel) return undefined;
	return fallback;
}

/**
 * Fail a structured reply that is the schema's type names instead of an answer
 * (schema-echo.ts). It satisfies the schema, so nothing before this refuses it.
 *
 * Thrown from inside the attempt so that it is handled as the bad draw it is:
 * `isRetryableError` retries it, the fallback takes it after that, the trace
 * shows the attempt at ERROR, and the cache never sees it. The tokens ride
 * along, as on a null parse, because the provider billed them.
 */
function refuseSchemaEcho(
	result: CompletionResult,
	name: string,
	provider: string,
	model: string
): void {
	let reply: unknown;
	try {
		reply = JSON.parse(result.content);
	} catch {
		return;
	}
	if (!isSchemaEcho(reply)) return;

	const failure = new LLMOutputValidationError(
		`Failed to generate JSON matching ${name}: ${provider} echoed the schema instead of ` +
			`answering: ${result.content.substring(0, 200)}`,
		provider,
		model
	);
	throw Object.assign(failure, { usage: result.usage });
}

/** The error with the billed attempts on it: worker/unscorable-jobs.ts reads them. */
function withFailedAttempts(error: unknown, failedAttempts: FailedAttempt[]): unknown {
	if (failedAttempts.length === 0 || typeof error !== 'object' || error === null) return error;
	return Object.assign(error, { failedAttempts });
}

/**
 * Generate chat completion with token usage tracking.
 * Returns both the content and token usage for credit billing.
 *
 * Traced when telemetry is on (llm/trace.ts): the call as a span named by its
 * prompt key, and each provider attempt as a generation under it.
 */
export async function generateChatCompletionTracked(
	messages: ChatMessage[],
	options: ChatCompletionOptions = {}
): Promise<CompletionResult> {
	return traceLlmCall(options.promptKey, messages, (markCache) =>
		completeTracked(messages, options, markCache)
	);
}

const DEFAULT_MAX_TOKENS = 8192;

async function completeTracked(
	messages: ChatMessage[],
	options: ChatCompletionOptions,
	markCache: (use: 'hit' | 'off') => void
): Promise<CompletionResult> {
	const { model = config.llmModel, maxTokens = DEFAULT_MAX_TOKENS, provider } = options;
	const tools = boundTools(options);

	// Check cache first (cached = no usage, already billed), unless the caller
	// asked for a new answer (see ChatCompletionOptions.cache) or bound tools
	// (ChatCompletionOptions.tools).
	const cacheKey = options.cache === false || tools ? null : generateCacheKey(messages, options);
	if (cacheKey === null) {
		markCache('off');
	} else {
		const cachedResponse = await llmCache.get(cacheKey, model);
		if (cachedResponse) {
			markCache('hit');
			return { content: cachedResponse, usage: null, fromCache: true };
		}
	}

	// After the cache, since a cached answer costs nothing (llm/spend-limit.ts).
	let release: () => Promise<void>;
	try {
		const inputChars = JSON.stringify([messages, tools?.definitions]).length;
		release = await holdDailySpend(
			mostItCosts(provider || config.llmProvider, model, inputChars, maxTokens)
		);
	} catch (error) {
		if (!(error instanceof DailySpendLimitReached)) throw error;
		throw new LLMQuotaExceededError(error.message, provider || config.llmProvider, model);
	}
	try {
		return await askProviders(messages, options, tools, cacheKey);
	} finally {
		await release();
	}
}

/** The call itself, with its retries and its fallback. Each attempt is tallied as it ends. */
async function askProviders(
	messages: ChatMessage[],
	options: ChatCompletionOptions,
	tools: ReturnType<typeof boundTools>,
	cacheKey: string | null
): Promise<CompletionResult> {
	const {
		model = config.llmModel,
		maxTokens = DEFAULT_MAX_TOKENS,
		temperature = DEFAULT_TEMPERATURE,
		structuredOutput,
		provider
	} = options;

	// Billed and answered nothing, each reported as it happens. Whoever counts them
	// may end the call there (ChatCompletionOptions.onFailedAttempt).
	const failedAttempts: FailedAttempt[] = [];
	let stopped = false;

	const attempt = (activeProvider: string | undefined, activeModel: string) =>
		traceAttempt(
			{
				name: callName(options.promptKey),
				provider: activeProvider || config.llmProvider,
				model: activeModel,
				messages,
				temperature,
				maxTokens,
				structured: structuredOutput !== undefined,
				tools: tools?.definitions.map((tool) => tool.name),
				prompt: promptRef(options.promptKey, options.promptFingerprint)
			},
			async () => {
				// Tallied per attempt, failures included: a provider bills a generation
				// that failed validation, and the retry pays again (llm/spend-limit.ts).
				const ranOn = activeProvider || config.llmProvider;
				const noteFailure = async (usage: TokenUsage | null | undefined) => {
					if (!usage) return;
					const failed = { provider: ranOn, model: activeModel, usage };
					failedAttempts.push(failed);
					if (await options.onFailedAttempt?.(failed)) stopped = true;
				};
				let result: CompletionResult;
				try {
					result = await generateWithLangChain(
						messages,
						activeModel,
						maxTokens,
						temperature,
						structuredOutput,
						activeProvider,
						tools
					);
				} catch (error) {
					const usage = (error as { usage?: TokenUsage | null })?.usage;
					await noteFailure(usage);
					if (usage) await recordSpend(ranOn, activeModel, usage);
					throw error;
				}
				if (result.usage) await recordSpend(ranOn, activeModel, result.usage);
				if (structuredOutput) {
					try {
						refuseSchemaEcho(result, structuredOutput.name, ranOn, activeModel);
					} catch (error) {
						await noteFailure(result.usage);
						throw error;
					}
				}
				return result;
			}
		);

	// Make completion request with retry logic
	let result: CompletionResult;
	try {
		result = await withRetry(() => attempt(provider, model), {
			maxAttempts: config.retryMaxAttempts,
			initialDelay: config.retryInitialDelay,
			maxDelay: config.retryMaxDelay,
			shouldRetry: (error) => !stopped && isRetryableError(error)
		});
	} catch (primaryError) {
		const fallback = usableFallback(options.fallback, provider || config.llmProvider, model);
		if (stopped || !fallback || !isFallbackEligible(primaryError)) {
			throw withFailedAttempts(primaryError, failedAttempts);
		}

		/**
		 * The primary's failed attempts are not free: a provider bills a failed
		 * generation like a successful one, but `ai_chats` holds one row per call
		 * with one provider/model on it, and what that row ends up holding is
		 * whatever ANSWERED. So the row of a call that failed over under-reports its
		 * tokens by whatever the primary burned. A second row for a call the user
		 * made once would corrupt every count that groups by prompt. The account's
		 * count of failed calls (failed-attempts.ts) and this log line are where
		 * that spend is visible.
		 */
		errorTracker.logWarning('LLM primary failed; trying the fallback provider', {
			operation: 'generateChatCompletionTracked',
			metadata: {
				primary: `${provider || config.llmProvider}/${model}`,
				fallback: `${fallback.provider}/${fallback.model}`,
				error: primaryError instanceof Error ? primaryError.message : String(primaryError)
			}
		});

		try {
			/**
			 * ONE attempt, not another `withRetry` budget.
			 *
			 * The primary has already spent three attempts and up to a 60s
			 * provider-supplied wait getting here. A second full budget would turn a
			 * slow failure into a much slower one on the only path this is enabled
			 * for — user-facing writing, where someone is watching a spinner. If the
			 * fallback is also rate-limited, both providers are saturated and waiting
			 * longer is not the answer.
			 */
			result = { ...(await attempt(fallback.provider, fallback.model)), fallbackUsed: fallback };
		} catch (fallbackError) {
			// The primary's error is the proximate cause and names the fault worth
			// fixing, so it is what the caller sees. The fallback's is logged rather
			// than thrown: a fallback that is itself misconfigured must not present
			// as the reason the primary failed.
			errorTracker.logError(
				'LLM fallback failed too',
				fallbackError instanceof Error ? fallbackError : new Error(String(fallbackError)),
				{
					operation: 'generateChatCompletionTracked',
					metadata: { fallback: `${fallback.provider}/${fallback.model}` }
				}
			);
			throw withFailedAttempts(primaryError, failedAttempts);
		}
	}

	// Cache the raw content. Keyed on the model that was ASKED for, including
	// when the fallback answered: the next identical request asks for the primary
	// again, and a valid answer to that request is what the cache holds.
	if (cacheKey !== null) await llmCache.set(cacheKey, result.content, model, config.llmCacheTTL);

	return result;
}

/**
 * Generate chat completion with structured JSON output
 * When structuredOutput is provided, automatically parses the JSON response
 */
/*
 * `T = any` rather than `unknown`: the caller names the shape it expects
 * (`generateChatCompletion<JobList>(...)`), and the default is only reached by
 * callers that do not care. `unknown` would make those narrow a value they
 * already chose to ignore.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
export async function generateChatCompletion<T = any>(
	messages: ChatMessage[],
	options: ChatCompletionOptions & { structuredOutput: StructuredOutputConfig }
): Promise<T>;

/**
 * Generate chat completion with text output
 * When structuredOutput is not provided, returns raw string
 */
export async function generateChatCompletion(
	messages: ChatMessage[],
	options?: ChatCompletionOptions
): Promise<string>;

export async function generateChatCompletion(
	messages: ChatMessage[],
	options: ChatCompletionOptions = {}
): Promise<string> {
	const result = await generateChatCompletionTracked(messages, options);
	return completionOutput(result, options);
}

/**
 * What `generateChatCompletion` hands back for a result: the parsed JSON when
 * the call asked for structured output, else the text.
 */
export function completionOutput(result: CompletionResult, options: ChatCompletionOptions = {}) {
	if (!options.structuredOutput) return result.content;
	try {
		return JSON.parse(result.content);
	} catch (error) {
		const model = options.model ?? config.llmModel;
		throw new Error(
			`Failed to parse JSON response from LLM (${config.llmProvider}/${model}): ${
				error instanceof Error ? error.message : String(error)
			}\nResponse was: ${result.content.substring(0, 500)}${
				result.content.length > 500 ? '...' : ''
			}`,
			{ cause: error }
		);
	}
}
