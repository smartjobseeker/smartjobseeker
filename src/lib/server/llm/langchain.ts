/**
 * LangChain-based LLM utilities for chat completions
 * Supports multiple providers: Groq, Gemini (Google Generative AI), OpenAI, DeepSeek, and Cerebras
 */

import { ChatGroq } from '@langchain/groq';
import { ChatCerebras } from '@langchain/cerebras';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
	AIMessage,
	type BaseMessage,
	HumanMessage,
	SystemMessage,
	ToolMessage
} from '@langchain/core/messages';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getEnv } from '#lib/tools/get-env.ts';
import { llmCache } from './cache.js';
import { assertUnderDailyLimit, DailySpendLimitReached, recordSpend } from './spend-limit.js';
import { recordProviderRefusal } from './provider-refusals.js';
import { callName, recordSentMessages, traceAttempt, traceLlmCall } from './trace';
import { DEFAULT_TEMPERATURE } from '#lib/server/ai-chat/prompt-templates.ts';
import { promptRef } from '#lib/server/ai-chat/prompt-registry.ts';
import { geminiResponseSchema, parseStructuredReply } from './gemini-schema';
import { isSchemaEcho } from './schema-echo';
import { isRetryableError, withRetry } from '#lib/server/utils/retry.ts';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';
import { config } from '#lib/server/config.ts';

/**
 * Base class for LLM errors
 */
export class LLMError extends Error {
	constructor(
		message: string,
		public readonly provider: string,
		public readonly model: string
	) {
		super(message);
		this.name = 'LLMError';
	}
}

/**
 * Thrown when API quota/balance is insufficient
 * This is a permanent error - scraping should stop immediately
 */
export class LLMQuotaExceededError extends LLMError {
	constructor(message: string, provider: string, model: string) {
		super(message, provider, model);
		this.name = 'LLMQuotaExceededError';
	}
}

/**
 * Thrown when authentication fails (invalid API key)
 * This is a permanent error - scraping should stop immediately
 */
export class LLMAuthenticationError extends LLMError {
	constructor(message: string, provider: string, model: string) {
		super(message, provider, model);
		this.name = 'LLMAuthenticationError';
	}
}

/**
 * Thrown when rate limit is hit
 * This is potentially retryable after a delay
 */
export class LLMRateLimitError extends LLMError {
	/** HTTP status — lets generic retry logic (`isRetryableError`) recognize this
	 *  as a 429 without string-matching the message. Without it the error was
	 *  treated as non-retryable and the very first rate-limit blip killed the run. */
	public readonly status = 429;
	constructor(
		message: string,
		provider: string,
		model: string,
		/** Seconds the provider told us to wait before the quota window resets. */
		public readonly retryAfter?: number
	) {
		super(message, provider, model);
		this.name = 'LLMRateLimitError';
	}
}

/**
 * Thrown when the model fails to produce valid structured output
 * (e.g. Groq's json_validate_failed / "max completion tokens reached").
 * Per-request, content-driven — NOT fatal at the scraper level.
 */
export class LLMOutputValidationError extends LLMError {
	constructor(message: string, provider: string, model: string) {
		super(message, provider, model);
		this.name = 'LLMOutputValidationError';
	}
}

/**
 * Substrings that identify per-request structured-output failures.
 * Exposed so non-LLM layers (e.g. scraper fatal-error classifier) can
 * recognise these even when the typed error is lost across a try/catch
 * that re-wraps it as a plain Error.
 */
export const LLM_OUTPUT_VALIDATION_PATTERNS = [
	'json_validate_failed',
	'max completion tokens reached',
	'failed to generate json'
] as const;

export function isLLMOutputValidationMessage(message: string): boolean {
	const lower = message.toLowerCase();
	return LLM_OUTPUT_VALIDATION_PATTERNS.some((p) => lower.includes(p));
}

/**
 * Provider-down phrasings that carry no `status` we can read.
 *
 * The human-readable forms rather than the bare numbers: "503" as a substring
 * also matches a token count, and the errors worth catching here all spell the
 * condition out. Anything that does arrive with a numeric status is already
 * covered by `isRetryableError`'s 5xx branch.
 */
const FALLBACK_ELIGIBLE_MESSAGE_PATTERNS = [
	'service unavailable',
	'temporarily unavailable',
	'overloaded',
	'internal server error',
	'bad gateway'
] as const;

/**
 * Whether a failed call is worth re-trying on a DIFFERENT provider.
 *
 * The exclusions are the point. A bad key and an empty balance are the two
 * classes where failing loudly is the correct behaviour: they are configuration
 * faults, they do not clear on their own, and a fallback converts a five-minute
 * fix into a silent migration of the workload (and the bill) onto the other
 * provider. Measured on dev over seven months: 288 auth and 256 quota failures,
 * against 3 calls that failed because a provider was actually overloaded. The
 * failover most people picture insures against the 3; the danger is what it does
 * to the 544.
 *
 * Rate limits ARE eligible, including the long-window ones `isRetryableError`
 * declines to sit out: a second provider is exactly the right answer to "this
 * one's quota window is exhausted for the next hour".
 *
 * Output-validation failures are eligible as a last resort. Three attempts on
 * one model have already failed by the time this is consulted, so the schema is
 * either unsatisfiable for that model or the sampling is unlucky, and a
 * different model resolves both readings.
 */
export function isFallbackEligible(error: unknown): boolean {
	if (error instanceof LLMAuthenticationError || error instanceof LLMQuotaExceededError) {
		return false;
	}
	if (error instanceof LLMRateLimitError || error instanceof LLMOutputValidationError) {
		return true;
	}
	if (!(error instanceof Error)) return false;
	if (isRetryableError(error)) return true;
	const lower = error.message.toLowerCase();
	return FALLBACK_ELIGIBLE_MESSAGE_PATTERNS.some((p) => lower.includes(p));
}

/**
 * Parse API errors and throw appropriate LLM error types
 */
/**
 * Seconds until a rate limit lifts, read from the provider's "try again in" text.
 *
 * Groq writes the wait as a run of units: "5m19.3344s", "3.2s", "2h15m", and for a
 * per-minute token blip "75.36ms". The pattern this replaced required a seconds
 * component, so it missed milliseconds (and "2h15m"). A 429 without a parsed wait is
 * not retried (see isRetryableError), so the shortest, most harmless rate limits
 * were exactly the ones that failed the call: 1 of 240 matcher golden-set calls on
 * 2026-09-17. Rounded up to whole seconds, so a sub-second wait still reads as short.
 */
export function parseRetryAfterSeconds(message: string): number | undefined {
	const run = message.match(/try again in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i);
	if (!run) return undefined;
	const unitSeconds: Record<string, number> = { h: 3600, m: 60, s: 1, ms: 0.001 };
	let seconds = 0;
	for (const [, value, unit] of run[1].matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/gi)) {
		seconds += parseFloat(value) * unitSeconds[unit.toLowerCase()];
	}
	return Math.ceil(seconds);
}

function handleLLMError(error: unknown, provider: string, model: string): never {
	const originalMessage = error instanceof Error ? error.message : String(error);
	const messageLower = originalMessage.toLowerCase();

	// Brief error log - full details are stored in ai_chat.error field
	const truncatedMessage =
		originalMessage.length > 150 ? originalMessage.substring(0, 150) + '...' : originalMessage;
	console.error(`[LLM Error] ${provider}/${model}: ${truncatedMessage}`);

	// Check for quota/balance errors (402, insufficient balance, quota exceeded,
	// and the providers' own monthly caps). The caps need naming because neither
	// looks like a quota error: Groq's spend limit answers 400 with code
	// `blocked_api_access`, which would pass through as an unknown error and
	// bench every job the matcher tries, and Gemini's spend cap and empty prepay
	// balance answer 429, which the rate-limit branch below would take and fail
	// over to the other provider. Checked before that branch for that reason.
	if (
		messageLower.includes('insufficient balance') ||
		messageLower.includes('402') ||
		messageLower.includes('quota exceeded') ||
		messageLower.includes('out of credits') ||
		messageLower.includes('blocked_api_access') ||
		messageLower.includes('spending cap') ||
		messageLower.includes('prepayment credits are depleted')
	) {
		void recordProviderRefusal(provider, originalMessage);
		const enhancedMessage = `💳 Quota/balance exceeded for ${provider}/${model}. Please check your API credits and billing.`;
		throw new LLMQuotaExceededError(enhancedMessage, provider, model);
	}

	// Check for authentication errors (401, unauthorized, invalid API key)
	if (
		messageLower.includes('authentication fail') ||
		messageLower.includes('401') ||
		messageLower.includes('unauthorized') ||
		messageLower.includes('invalid api key') ||
		messageLower.includes('incorrect api key')
	) {
		const enhancedMessage = `🔐 Authentication failed for ${provider}/${model}. Please check your API key is valid and has the correct permissions.`;
		throw new LLMAuthenticationError(enhancedMessage, provider, model);
	}

	// Check for rate limit errors (429)
	if (
		messageLower.includes('rate limit') ||
		messageLower.includes('429') ||
		messageLower.includes('too many requests')
	) {
		// Try to extract status code and additional error details
		let statusCode = '';
		let apiErrorDetails = '';

		// Check if error object has additional properties (from LangChain/API)
		if (error && typeof error === 'object') {
			const errorObj = error as {
				status?: string | number;
				statusCode?: string | number;
				response?: { data?: unknown };
				error?: { message?: string };
			};

			// Try to get status code
			if (errorObj.status) {
				statusCode = ` (HTTP ${errorObj.status})`;
			} else if (errorObj.statusCode) {
				statusCode = ` (HTTP ${errorObj.statusCode})`;
			}

			// Try to get response body or additional error info
			if (errorObj.response?.data) {
				try {
					const responseData =
						typeof errorObj.response.data === 'string'
							? errorObj.response.data
							: JSON.stringify(errorObj.response.data);
					apiErrorDetails = ` API response: ${responseData.substring(0, 200)}`;
				} catch {
					// Ignore JSON stringify errors
				}
			} else if (errorObj.error?.message) {
				apiErrorDetails = ` Details: ${errorObj.error.message}`;
			}
		}

		const retryAfter = parseRetryAfterSeconds(originalMessage);
		let retryMessage = '';
		if (retryAfter !== undefined) {
			const hours = Math.floor(retryAfter / 3600);
			const minutes = Math.floor((retryAfter % 3600) / 60);
			const seconds = retryAfter % 60;
			if (hours > 0) {
				retryMessage = ` Retry in ${hours}h ${minutes}m.`;
			} else if (minutes > 0) {
				retryMessage = ` Retry in ${minutes}m ${seconds}s.`;
			} else {
				retryMessage = ` Retry in ${seconds}s.`;
			}
		}

		// Try to extract usage info (Groq format)
		// "Limit 500000, Used 489308, Requested 12540"
		const usageMatch = originalMessage.match(/Limit (\d+),\s*Used (\d+),\s*Requested (\d+)/i);
		let usageInfo = '';
		if (usageMatch) {
			const limit = parseInt(usageMatch[1]);
			const used = parseInt(usageMatch[2]);
			const remaining = limit - used;
			const percentUsed = ((used / limit) * 100).toFixed(1);

			usageInfo = ` Used ${used.toLocaleString()}/${limit.toLocaleString()} tokens (${percentUsed}%, ${remaining.toLocaleString()} remaining).`;
		}

		const enhancedMessage = `🚫 Rate limit exceeded for ${provider}/${model}${statusCode}.${usageInfo}${retryMessage}${
			apiErrorDetails ? '\n' + apiErrorDetails : ''
		}\n\nOriginal error: ${originalMessage}`;
		throw new LLMRateLimitError(enhancedMessage, provider, model, retryAfter);
	}

	// Per-request structured-output failures (e.g. Groq json_validate_failed
	// when the model exhausts max_completion_tokens before closing the JSON).
	// These are content-driven and must not be treated as fatal by callers.
	if (isLLMOutputValidationMessage(originalMessage)) {
		throw new LLMOutputValidationError(originalMessage, provider, model);
	}

	// Re-throw original error if not recognized
	if (error instanceof Error) {
		throw error;
	}
	throw new Error(originalMessage);
}

/**
 * A tool the model may call: a function definition with a JSON Schema for its
 * arguments, which is what the MCP server already generates for every read
 * and every capability (mcp/tools.ts). Sent to each provider in OpenAI's
 * function shape, which LangChain's Groq and Gemini bindings both take as it
 * is; Gemini's drops `additionalProperties` on the way, and reads the rest.
 */
export interface ToolDefinition {
	name: string;
	description: string;
	/** A JSON Schema object for the arguments. */
	parameters: Record<string, unknown>;
}

/** One call the model asked for. The id pairs it with the tool message that answers it. */
export interface ToolCall {
	id: string;
	name: string;
	args: Record<string, unknown>;
}

/**
 * Chat message format for LLM requests.
 *
 * Four roles. An assistant message may carry the calls the model made beside
 * its text, and a tool message answers one of them by id; `convertMessages`
 * replays both as the provider's own call and result messages, so a loop that
 * executes the calls and asks again sends the exchange the provider expects.
 * `providerData` is whatever the provider attached to the calls and wants back
 * with them (Gemini's thought signatures): opaque here, replayed whole, and
 * left out of the trace.
 */
export type ChatMessage =
	| { role: 'system' | 'user'; content: string }
	| {
			role: 'assistant';
			content: string;
			toolCalls?: ToolCall[];
			providerData?: Record<string, unknown>;
	  }
	| {
			role: 'tool';
			content: string;
			/** The id of the call this answers. */
			toolCallId: string;
			/** The tool that was called. Gemini requires it on the answer. */
			name: string;
			/** The tool refused or failed; the provider may show the model the answer as an error. */
			isError?: boolean;
	  };

/**
 * JSON schema for structured output
 */
/**
 * Structured output configuration using Zod schema
 */
export interface StructuredOutputConfig {
	name: string;
	/**
	 * Any caller's schema. `z.ZodType<unknown>` looks stricter and is not: zod's
	 * output parameter is covariant, so a `ZodType<Job>` stops being assignable
	 * here and every caller needs a cast instead of this one line.
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
	schema: z.ZodType<any>;
}

/**
 * Options for chat completion requests
 */
export interface ChatCompletionOptions {
	model?: string;
	maxTokens?: number;
	temperature?: number;
	structuredOutput?: StructuredOutputConfig;
	/** Override the LLM provider for this call (defaults to config.llmProvider). */
	provider?: string;
	/**
	 * Second provider/model, tried ONCE if the primary exhausts its retries with
	 * a failure a different provider could survive (see `isFallbackEligible`).
	 *
	 * Deliberately opt-in per call rather than global. Failing over is only right
	 * where a different model's output is interchangeable with the primary's:
	 * user-facing writing, which a person reads and can regenerate. It is wrong
	 * for the matcher (two models produce scores that are not comparable, and the
	 * jobs list filters on score) and wrong for embeddings (a different provider
	 * is a different vector space). So the policy lives with the caller that
	 * knows which of those it is, not here.
	 *
	 * The result carries `fallbackUsed` when this ran. Any caller that records
	 * provider/model must read it.
	 */
	fallback?: { provider: string; model: string };
	/**
	 * What this call is for: the key in prompt-templates.ts when it renders one,
	 * else a name for the inline prompt (usually the structured-output name).
	 *
	 * Metadata only. It never reaches the provider and is left out of the cache
	 * key, so passing it changes no answer and no cache entry. It is here so the
	 * layer that makes the call knows which prompt it is making, rather than
	 * each caller guessing it back from the text afterwards.
	 */
	promptKey?: string;
	/**
	 * Which version of the `promptKey` template the call rendered, when it is
	 * not the template as it is now: a generation replayed from an `ai_chats`
	 * row ran the version the row recorded. Metadata only, like `promptKey`; it
	 * links the call's generations to that version in Langfuse.
	 */
	promptFingerprint?: string;
	/**
	 * Whether the response cache may answer this call and keep its answer. On
	 * unless this is false.
	 *
	 * The cache keys on the model and the exact messages (cache.ts), so an
	 * identical request within its TTL gets the earlier answer back without a
	 * model call. That suits a judgement or an extraction, where the same input
	 * should give the same output. It is wrong where someone asked for a new
	 * text: "generate again" handed them a copy of the one they had just turned
	 * down. Sixteen Gemini writing calls on dev in August and September 2026
	 * were answered that way, and when the model got one wrong (schema-echo.ts),
	 * asking again returned the same wrong reply.
	 *
	 * False neither reads nor writes: nothing asks for a writing call's answer
	 * again except someone who wants a different one.
	 */
	cache?: boolean;
	/**
	 * Tools the model may call on this turn. The result then carries
	 * `toolCalls` when it asked for any, beside whatever text it wrote, and the
	 * loop that executes them and asks again, with the calls and their results
	 * replayed as messages, belongs to the caller (ai-chat/agent).
	 *
	 * Not combined with `structuredOutput`: both providers implement that
	 * through tool calling, so one call cannot have both.
	 *
	 * The response cache is off for a call with tools. The answer to a round
	 * depends on what the tools returned as much as on the messages, and a loop
	 * handed a copy of an earlier round repeats it. Nor is a tool-calling
	 * round ever the same question twice: the one that is, is the loop's own
	 * memo to keep (same tool, same arguments).
	 */
	tools?: ToolDefinition[];
	/**
	 * Whether the model may call them. 'auto', the default, leaves it to the
	 * model; 'none' makes this call a reply, which is how a loop ends a round
	 * that has reached its cap: the model is told so and cannot call again.
	 */
	toolChoice?: 'auto' | 'none';
}

/**
 * Convert our ChatMessage format to LangChain BaseMessage format
 */
function convertMessages(messages: ChatMessage[]): BaseMessage[] {
	return messages.map((msg) => {
		switch (msg.role) {
			case 'system':
				return new SystemMessage(msg.content);
			case 'user':
				return new HumanMessage(msg.content);
			case 'assistant':
				return msg.toolCalls?.length
					? new AIMessage({
							content: msg.content,
							tool_calls: msg.toolCalls.map((call) => ({ ...call, type: 'tool_call' as const })),
							...(msg.providerData ? { additional_kwargs: msg.providerData } : {})
						})
					: new AIMessage(msg.content);
			case 'tool':
				return new ToolMessage({
					content: msg.content,
					tool_call_id: msg.toolCallId,
					name: msg.name,
					status: msg.isError ? 'error' : 'success'
				});
			default:
				throw new Error(`Unknown message role: ${(msg as { role: string }).role}`);
		}
	});
}

/**
 * Streaming off, on every model. Nothing here streams tokens, but a call made
 * inside a graph that is being read with `streamEvents` (the assistant agent,
 * ai-chat/agent/graph.ts) inherits that handler, and a LangChain chat model
 * then streams the response and adds the chunks up. google-genai 2.3.2
 * reports input and output tokens as deltas per chunk, so those sum right,
 * and the cached count as the whole on every chunk, so that one does not: the
 * first agent turn with a cache hit recorded 143,829 cached tokens on a
 * 25,784-token call (ai_chats 153573, 2026-10-17). With streaming off,
 * `invoke` is one response with one usage block, whichever caller runs it.
 * Set on the instance: the constructor field of the same name is declared and
 * ignored (core 1.2.12). Token streaming of the reply, when it comes, has to
 * lift this and fix the count instead.
 */
function withoutStreaming<M extends BaseChatModel>(model: M): M {
	model.disableStreaming = true;
	return model;
}

/**
 * Create appropriate LangChain chat model based on provider
 */
function createLangChainModel(
	provider: string,
	model: string,
	temperature: number,
	maxTokens: number
): BaseChatModel {
	switch (provider) {
		case 'groq': {
			const apiKey = config.groqApiKey || getEnv('SJS_LLM_API_KEY_GROQ', '');
			// GPT-OSS models are reasoning models: they emit reasoning tokens before
			// the answer, all counted against max_completion_tokens. On our
			// small-budget JSON calls (e.g. the 256-token filter-opener lookup) the
			// reasoning can consume the whole budget, leaving an empty body that
			// Groq rejects with `json_validate_failed` (failed_generation: "").
			// Cap reasoning to "low" so a JSON answer always fits; it also cuts
			// latency and cost. Only reasoning models accept this param, so gate it.
			const isReasoningModel = /gpt-oss/i.test(model);
			return withoutStreaming(
				new ChatGroq({
					apiKey,
					model,
					temperature,
					maxTokens,
					...(isReasoningModel ? { reasoningEffort: 'low' } : {})
				})
			);
		}

		case 'gemini': {
			const apiKey = config.geminiApiKey;
			// Gemini thinks before it answers, and the thoughts are billed as output
			// AND charged against maxOutputTokens — the same shape as the gpt-oss
			// reasoning problem handled above, on the provider where nothing bounded
			// it. They appear in `total_tokens` and in neither of the other two
			// counts, so the budget can be exhausted by tokens no log shows: a turn
			// asking for a full job-description rewrite spent 7,219 thinking and had
			// 958 left for the answer against a cap of 8,192 (2.5 Pro). The JSON
			// stopped mid-object, withStructuredOutput parsed it to null, and the
			// user got an error for a turn that had cost real money. Identical
			// prompt, other runs: ~3,800 thinking and a complete answer — which is
			// why it presents as intermittent rather than as the systematic
			// mis-sizing it is.
			//
			// `maxTokens` means "how long an answer may be" — it is what every
			// non-thinking provider above gets, for the answer alone. So the thoughts
			// are given their own room ON TOP of it rather than being made to share
			// it. Sharing is the bug; halving the budget and hoping is the same bug
			// with a smaller constant.
			//
			// Two generations, two dials:
			//
			//  - 2.5 takes a numeric `thinkingBudget`. It is a steer, not a ceiling:
			//    asked for 4,096 the model has still returned 5,571 (measured), which
			//    is why the cap is the sum and not the max of the two. 2.5 Pro cannot
			//    have thinking turned off and rejects a budget below 128.
			//  - 3.x takes a `thinkingLevel` and ignores the sampling parameters.
			//    Probed on gemini-3.8-flash 2026-11-03 (same prompt throughout): a
			//    budget of 2,048 or less turned thinking OFF outright, 4,096 or more
			//    thought like MEDIUM (~500 thoughts on a 300-token answer), LOW did
			//    not think at all, HIGH about half as much again as MEDIUM. So on 3.x
			//    the budget was an on/off switch keyed on `maxTokens`; the level says
			//    what is meant (config.geminiThinkingLevel, MEDIUM by default, which
			//    is what the 8,192-token default was getting). The thoughts' room is
			//    one full answer's worth: the probes thought 1-2x their answer, and
			//    a hard turn thinks more while answering less. `temperature` is left
			//    out: "deprecated and ignored" since 3.6, and the docs say a later
			//    generation returns a 400 for it.
			//
			// Only for models that have it: the field is an error on models that
			// don't think, which is every Gemini before 2.5.
			const generation = /gemini-(\d+)(?:\.(\d+))?/.exec(model);
			const major = generation ? Number(generation[1]) : 0;
			const minor = generation?.[2] ? Number(generation[2]) : 0;
			if (major >= 3) {
				return withoutStreaming(
					new ChatGoogleGenerativeAI({
						apiKey,
						model,
						maxOutputTokens: maxTokens * 2,
						thinkingConfig: { thinkingLevel: config.geminiThinkingLevel }
					})
				);
			}
			const thinks = major === 2 && minor >= 5;
			const thinkingBudget = Math.max(128, Math.floor(maxTokens / 2));
			return withoutStreaming(
				new ChatGoogleGenerativeAI({
					apiKey,
					model,
					temperature,
					maxOutputTokens: thinks ? maxTokens + thinkingBudget : maxTokens,
					...(thinks ? { thinkingConfig: { thinkingBudget } } : {})
				})
			);
		}

		case 'openai': {
			const apiKey = config.openaiApiKey;
			return withoutStreaming(
				new ChatOpenAI({
					apiKey,
					model,
					temperature,
					maxTokens
				})
			);
		}

		case 'deepseek': {
			const apiKey = config.deepseekApiKey;
			return withoutStreaming(
				new ChatOpenAI({
					apiKey,
					model,
					temperature,
					maxTokens,
					configuration: {
						baseURL: 'https://api.deepseek.com'
					}
				})
			);
		}

		case 'cerebras': {
			const apiKey = config.cerebrasApiKey;
			if (!apiKey) {
				throw new LLMAuthenticationError(
					'Cerebras API key not configured. Set SJS_LLM_API_KEY_CEREBRAS.',
					'cerebras',
					model
				);
			}
			// NOTE — no reasoning cap here, and gpt-oss-120b is served on this
			// provider too. The Groq branch above pins `reasoningEffort: 'low'`
			// because a reasoning model's thoughts are charged against the
			// completion budget, and on a small-budget JSON call they can eat all of
			// it and return `json_validate_failed` with an empty body. Cerebras is
			// the one other provider on the JSON-mode path, so it is the natural
			// extraction fallback, and it would meet that trap uncapped.
			//
			// Not fixed rather than fixed blind: `@langchain/cerebras` exposes no
			// reasoning option, and the account behind SJS_LLM_API_KEY_CEREBRAS
			// answers "payment required", so whether the API accepts an
			// OpenAI-style `reasoning_effort` passthrough could not be probed
			// (2026-09-19). Settle that before pointing extraction here; the
			// passthrough shape to copy is the `response_format` cast further down.
			return new ChatCerebras({
				apiKey,
				model,
				temperature,
				maxTokens
			});
		}

		default:
			throw new Error(`Unknown LLM provider: ${provider}`);
	}
}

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
	// name the call, they do not change what is asked. So is `cache`, which says
	// whether to look here at all: a call that passes `cache: true` shares its
	// entries with one that leaves it out.
	const cacheable = { ...options };
	delete cacheable.fallback;
	delete cacheable.promptKey;
	delete cacheable.promptFingerprint;
	delete cacheable.cache;
	return JSON.stringify({ messages, options: cacheable });
}

/**
 * NOTE — there used to be a `handleGeminiSystemMessageLimit()` here that, for
 * Gemini only, dropped the system message when it exceeded 1000 characters and
 * glued its text onto the FIRST user message instead.
 *
 * It was wrong twice over. Gemini 1.5+ takes a `systemInstruction` as large as
 * the context window, so the 1000-char threshold fired on essentially every
 * call we make (our interpolated writing prompts run to ~100 KB) — meaning
 * Gemini effectively never received a system message at all. And once threads
 * became real multi-turn conversations, "first user message" stopped being the
 * current instruction and became the OLDEST turn, so the whole context block
 * would have been buried mid-conversation.
 *
 * Do not reintroduce a size-based collapse. If a provider ever genuinely needs
 * one, it must merge into the LAST human message, not the first.
 */

/**
 * Token usage from an LLM call
 */
export interface TokenUsage {
	inputTokens: number;
	/** The visible answer. Never includes `reasoningTokens`. */
	outputTokens: number;
	/**
	 * Everything the call spent: input, output and reasoning. It is what
	 * credits are charged on, because every token a call spends is charged to
	 * the user it was spent for, thinking included (decided 2026-09-25,
	 * planning/LANGFUSE.md, change 2).
	 *
	 * Until then this was input plus output as reported, which on Gemini left
	 * the thinking out: @langchain/google-genai reports it only in its own
	 * total. A gemini-2.5-pro writing call thinks for up to its thinking budget,
	 * so counting it raises what those calls charge.
	 */
	totalTokens: number;
	/**
	 * Tokens the model spent thinking before it answered, billed at the output
	 * rate. Disjoint from `outputTokens`, so output plus reasoning is everything
	 * the provider bills as output.
	 *
	 * Gemini 2.5 is the case this exists for. @langchain/google-genai maps
	 * `output_tokens` to `candidatesTokenCount` and reports the thoughts only in
	 * `total_tokens`, so until this was recorded every thinking token was
	 * invisible to the token counts and to `estimateProviderCostUsd`, by up to
	 * the thinking budget per call. A provider that reports
	 * `output_token_details.reasoning` counts it INSIDE `output_tokens`
	 * (OpenAI's convention); it is taken out of `outputTokens` here so the two
	 * never overlap.
	 *
	 * 0 when the provider reports nothing. Groq's gpt-oss does reason, but
	 * reports the reasoning inside its completion tokens and not separately, so
	 * there it is part of `outputTokens` and priced correctly already.
	 */
	reasoningTokens: number;
	/**
	 * The part of `inputTokens` the provider served from a cached prefix — a
	 * subset, not an addition.
	 *
	 * Gemini 2.5 caches implicitly, and measuring it was the point: two identical
	 * 13.4k-token prefixes back to back on gemini-2.5-pro, 2026-08-06, came back
	 *
	 *   call 1: in=13399 cached=0     out=17  $0.01692
	 *   call 2: in=13399 cached=12264 out=22  $0.00317
	 *
	 * — 91% of the prefix cached and 81% off, with nothing built to make it
	 * happen. It works because the prompt is already the right shape: the profile
	 * blob is the single largest block and sits first, so every turn of a thread
	 * shares a long stable prefix. Anything that puts varying content ahead of it
	 * would quietly cost most of that, which is the real reason to record this —
	 * a regression in prompt ORDER now shows up as a number instead of a bill.
	 *
	 * The discount has a TTL, so the first turn of a conversation pays full price
	 * and its successors don't.
	 *
	 * 0 when the provider reports nothing, which is also what a provider that
	 * doesn't cache looks like. The two are not distinguished, deliberately:
	 * pricing treats both as "bill at the full rate".
	 */
	cachedInputTokens: number;
}

/**
 * Result from an LLM call including content and token usage
 */
export interface CompletionResult {
	content: string;
	usage: TokenUsage | null;
	/**
	 * Present only when the response cache answered (llm/cache.ts). No model was
	 * called, which is also why `usage` is null.
	 *
	 * For scripts that measure the model rather than use it. They turn the cache
	 * off with llmCache.disable(), and a golden run stops on an answer carrying
	 * this anyway, because a copy of an earlier answer is not a sample. A null
	 * `usage` cannot tell them: a real call whose provider reported no usage has
	 * one too.
	 */
	fromCache?: true;
	/**
	 * Present only when `options.fallback` produced this result.
	 *
	 * Callers that record which model ran MUST read it, because they recorded the
	 * primary before the call: `ai_chats` is stamped with provider/model at insert
	 * time, and `estimateProviderCostUsd` prices by "provider/model" and returns
	 * null on a key it doesn't know. Leaving the stamp alone would price a call
	 * against a model that never ran — the same silent-null failure that left 178
	 * gemini-2.5-pro charges unpriced.
	 */
	fallbackUsed?: { provider: string; model: string };
	/**
	 * The Langfuse generation this answer came from, when its trace is being
	 * recorded (llm/trace.ts): the `ai_chats` row keeps it, so what the applicant
	 * then does with the answer can be scored on it.
	 */
	observationId?: string;
	/**
	 * The calls the model asked for, when the call bound tools and it made
	 * any; `content` then holds whatever text it wrote beside them, often
	 * nothing. Absent on a reply that made none, which is how a loop knows the
	 * reply is the answer.
	 */
	toolCalls?: ToolCall[];
	/** What the provider attached to those calls and wants back with them. See ChatMessage. */
	providerData?: Record<string, unknown>;
}

/**
 * The two shapes a token count arrives in: LangChain's own `usage_metadata`,
 * and the raw OpenAI-compatible block providers leave on `response_metadata`.
 */
interface UsageBearingResult {
	usage_metadata?: {
		input_tokens?: number;
		output_tokens?: number;
		total_tokens?: number;
		input_token_details?: { cache_read?: number };
		output_token_details?: { reasoning?: number };
	};
	response_metadata?: {
		usage?: { prompt_tokens_details?: { cached_tokens?: number } };
		tokenUsage?: {
			promptTokens?: number;
			input_tokens?: number;
			completionTokens?: number;
			output_tokens?: number;
			totalTokens?: number;
			total_tokens?: number;
		};
		/**
		 * LangChain types this as `Partial<ResponseMetadata>`, whose keys are
		 * provider-specific and share none of the two above. Without this the
		 * whole thing is a weak type and an AIMessageChunk will not assign.
		 */
		[key: string]: unknown;
	};
}

/** Extract token usage from a LangChain AIMessage response */
function extractTokenUsage(result: UsageBearingResult | null | undefined): TokenUsage | null {
	// LangChain stores usage in usage_metadata (standard) or response_metadata
	const usage = result?.usage_metadata;
	if (usage) {
		const inputTokens = usage.input_tokens ?? 0;
		const reportedOutput = usage.output_tokens ?? 0;
		// Reported as part of the output (OpenAI's convention), or not reported
		// at all and visible only as the gap between the total and the two counts
		// (Gemini's thoughts). See TokenUsage.reasoningTokens.
		const reportedReasoning = usage.output_token_details?.reasoning;
		const reasoningTokens =
			reportedReasoning != null
				? Math.min(Math.max(reportedReasoning, 0), reportedOutput)
				: Math.max((usage.total_tokens ?? 0) - inputTokens - reportedOutput, 0);
		const outputTokens =
			reportedReasoning != null ? reportedOutput - reasoningTokens : reportedOutput;
		return {
			inputTokens,
			outputTokens,
			totalTokens: inputTokens + outputTokens + reasoningTokens,
			reasoningTokens,
			// Standard LangChain shape first. Providers that don't cache omit the
			// whole `input_token_details` object rather than reporting a zero.
			//
			// Groq is neither: it caches, discounts, and reports — just not here.
			// It fills `usage_metadata` (so this branch returns) while leaving
			// `input_token_details` off it entirely, and puts the number in the raw
			// OpenAI-compatible shape on response_metadata instead. Reading only the
			// standard path recorded 0 cached tokens on every Groq call ever made,
			// against an August 2026 invoice billing 155M of them at half price.
			//
			// Probed 2026-09-07 on gpt-oss-120b: a 30k-token prefix repeated three
			// times reported cached_tokens 0, 0, then 29952, with prompt_time
			// falling 1.27s -> 0.04s on the hit. A 4k prefix never cached at all, so
			// there is a size floor as well as a warm-up.
			cachedInputTokens:
				usage.input_token_details?.cache_read ??
				result?.response_metadata?.usage?.prompt_tokens_details?.cached_tokens ??
				0
		};
	}

	// Fallback: some providers put it in response_metadata
	const respMeta = result?.response_metadata;
	if (respMeta?.tokenUsage) {
		const tu = respMeta.tokenUsage;
		const inputTokens = tu.promptTokens ?? tu.input_tokens ?? 0;
		const outputTokens = tu.completionTokens ?? tu.output_tokens ?? 0;
		const totalTokens = tu.totalTokens ?? tu.total_tokens ?? 0;
		return {
			inputTokens,
			outputTokens,
			totalTokens,
			reasoningTokens: Math.max(totalTokens - inputTokens - outputTokens, 0),
			// No standard place for it on this path; the providers that land here
			// are the ones not reporting the standard shape in the first place.
			cachedInputTokens: 0
		};
	}

	return null;
}

/**
 * Generate chat completion using LangChain
 */
async function generateWithLangChain(
	messages: ChatMessage[],
	model: string,
	maxTokens: number,
	temperature: number,
	structuredOutput?: StructuredOutputConfig,
	providerOverride?: string,
	tools?: BoundTools
): Promise<CompletionResult> {
	const provider = providerOverride || config.llmProvider;

	try {
		// Create the appropriate LangChain model
		const chatModel = createLangChainModel(provider, model, temperature, maxTokens);

		// Convert messages to LangChain format
		const langChainMessages = convertMessages(messages);

		if (tools) {
			return await generateWithTools(chatModel, langChainMessages, tools, provider, model);
		}

		// Handle structured output if structuredOutput is provided
		if (structuredOutput) {
			// Use Zod schema directly (no conversion needed)
			const zodSchema = structuredOutput.schema;

			// For Groq and Cerebras, use JSON mode instead of structured output (tool calling)
			// These providers' tool calling has strict validation that conflicts with our schemas
			//
			// ⚠️ That claim is about Llama 4 and no longer holds for the configured
			// Groq model. Probed 2026-08-04 against openai/gpt-oss-120b with
			// `scripts/probe-groq-tools.ts`: bound tools, argument extraction, a
			// two-step loop feeding a tool result back, and the loose proposal schema
			// (enums, optional fields, array-of-objects) all worked — 4/4.
			//
			// It is left in place anyway, because "tool calling works" is not a
			// reason to change a JSON-mode path that works: the win would be nil and
			// the blast radius is every structured prompt in the app. What it DOES
			// settle is the question that made anyone ask — an agent/tool loop, which
			// cannot avoid tool calls, is not blocked on this provider.
			if (provider === 'groq' || provider === 'cerebras') {
				// IMPORTANT: Do NOT use zodToJsonSchema here - Llama 4 tends to echo JSON schema definitions
				// Instead, we rely on the system prompt already describing the expected output format
				// The structuredOutput.name tells us what type of response we expect

				// Add a simple reminder to output JSON data (not schema)
				const lastMessage = langChainMessages[langChainMessages.length - 1];
				if (lastMessage instanceof HumanMessage) {
					// For letter prompts, include the expected field names
					const isLetterPrompt =
						structuredOutput.name.includes('write_') ||
						structuredOutput.name.includes('followup_letter');
					const fieldHint = isLetterPrompt
						? structuredOutput.name === 'followup_letter'
							? ' Use exactly these JSON keys: "letter" (the complete letter text) and "summary" (brief summary of changes).'
							: ' Use exactly this JSON key: "letter" (the complete letter text).'
						: '';

					lastMessage.content =
						lastMessage.content +
						'\n\nIMPORTANT: Output ONLY a valid JSON object with actual DATA values. ' +
						'Do NOT output a JSON Schema definition. Do NOT include $ref, definitions, type declarations, or schema metadata. ' +
						'Just output the extracted data as JSON.' +
						fieldHint;
					const sent = String(lastMessage.content);
					recordSentMessages(
						messages.map((m, i) => (i === messages.length - 1 ? { ...m, content: sent } : m))
					);
				}

				// Invoke with JSON mode enabled to ensure valid JSON output.
				// `response_format` is an OpenAI-compatible passthrough that LangChain
				// forwards to providers (Groq, OpenAI) but isn't in its base option type.
				const result = await chatModel.invoke(langChainMessages, {
					response_format: { type: 'json_object' }
				} as Parameters<typeof chatModel.invoke>[1]);
				const responseContent =
					typeof result.content === 'string' ? result.content : String(result.content);

				// Parse and validate JSON response
				// Strip markdown code blocks if present (```json ... ``` or ``` ... ```)
				let jsonContent = responseContent.trim();
				const codeBlockMatch = jsonContent.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
				if (codeBlockMatch) {
					jsonContent = codeBlockMatch[1].trim();
				}

				// Try to parse JSON, with repair attempt for truncated responses
				let parsed: unknown;
				try {
					parsed = JSON.parse(jsonContent);
				} catch (jsonError) {
					// Check if JSON appears truncated (missing closing braces/brackets)
					const openBraces = (jsonContent.match(/{/g) || []).length;
					const closeBraces = (jsonContent.match(/}/g) || []).length;
					const openBrackets = (jsonContent.match(/\[/g) || []).length;
					const closeBrackets = (jsonContent.match(/]/g) || []).length;
					const isTruncated = openBraces > closeBraces || openBrackets > closeBrackets;

					if (isTruncated) {
						// Try to repair truncated JSON by closing incomplete strings and adding missing brackets/braces
						let repairedJson = jsonContent;

						// If we're inside a string (odd number of unescaped quotes after last complete value)
						// Try to close it
						const lastQuoteIndex = repairedJson.lastIndexOf('"');
						const afterLastQuote = repairedJson.substring(lastQuoteIndex + 1);
						if (
							lastQuoteIndex > 0 &&
							!afterLastQuote.includes('"') &&
							!afterLastQuote.match(/[}\],:]/)
						) {
							// We're likely inside an unclosed string - close it with null
							// Find the last complete key-value and truncate there
							const lastCompleteMatch = repairedJson.match(
								/^([\s\S]*[}\],])\s*"[^"]*"?\s*:?\s*"?[^"]*$/
							);
							if (lastCompleteMatch) {
								repairedJson = lastCompleteMatch[1];
							}
						}

						// Add missing closing brackets and braces
						const missingBrackets = openBrackets - (repairedJson.match(/]/g) || []).length;
						const missingBraces = openBraces - (repairedJson.match(/}/g) || []).length;
						repairedJson += ']'.repeat(missingBrackets) + '}'.repeat(missingBraces);

						try {
							parsed = JSON.parse(repairedJson);
							console.log(
								`      ⚠️ Repaired truncated JSON (closed ${missingBrackets} brackets, ${missingBraces} braces)`
							);
						} catch {
							// Repair failed, throw original error with truncation details
							throw new Error(
								`${provider} JSON response appears truncated (output token limit likely exceeded). ` +
									`Missing ${openBraces - closeBraces} closing braces, ${
										openBrackets - closeBrackets
									} closing brackets. ` +
									`Response length: ${responseContent.length} chars. Last 200 chars: ...${responseContent.slice(
										-200
									)}`
							);
						}
					} else {
						const errorMsg = jsonError instanceof Error ? jsonError.message : String(jsonError);
						throw new Error(
							`Failed to parse JSON response from ${provider}: ${errorMsg}\nResponse was: ${responseContent.substring(
								0,
								500
							)}`,
							{ cause: jsonError }
						);
					}
				}

				// Normalize response format before validation
				// LLMs sometimes return unwrapped responses (single object or array instead of {jobs: [...]})
				let normalizedParsed = parsed;
				if (structuredOutput.name.includes('extract_jobs')) {
					// For job extraction, ensure response has {jobs: [...]} wrapper
					if (Array.isArray(parsed)) {
						// LLM returned bare array - wrap it
						normalizedParsed = { jobs: parsed };
					} else if (parsed && typeof parsed === 'object' && !('jobs' in parsed)) {
						// Check if LLM returned object with numeric keys (e.g. { "25": {...}, "27": {...} })
						const values = Object.values(parsed);
						if (
							values.length > 0 &&
							values.every(
								(v) => v && typeof v === 'object' && ('clickableId' in v || 'title' in v)
							)
						) {
							normalizedParsed = { jobs: values };
						} else if ('clickableId' in parsed || 'title' in parsed) {
							// LLM returned single job object - wrap in array
							normalizedParsed = { jobs: [parsed] };
						}
					}
				}

				// Validate against Zod schema
				const usage = extractTokenUsage(result);
				try {
					const validated = zodSchema.parse(normalizedParsed);
					return { content: JSON.stringify(validated), usage };
				} catch (zodError) {
					// For job extraction, try per-item validation instead of rejecting everything.
					// A single malformed job object from the LLM shouldn't discard all valid ones.
					if (
						structuredOutput.name.includes('extract_jobs') &&
						normalizedParsed &&
						typeof normalizedParsed === 'object' &&
						'jobs' in normalizedParsed &&
						Array.isArray(normalizedParsed.jobs)
					) {
						try {
							const allJobs = normalizedParsed.jobs as unknown[];
							// `shape` exists only on a ZodObject and `_def` is zod's internal
							// node, neither of them on the ZodType this is declared as. Naming
							// the path we reach for beats `any`, which would also accept a typo.
							const jobSchema = (
								zodSchema as unknown as {
									shape?: { jobs?: { _def?: { element?: z.ZodTypeAny } } };
								}
							).shape?.jobs?._def?.element;
							if (jobSchema && allJobs.length > 0) {
								const validJobs = allJobs.filter((job) => {
									try {
										jobSchema.parse(job);
										return true;
									} catch {
										return false;
									}
								});
								if (validJobs.length > 0) {
									console.log(
										`      ⚠️ ${
											allJobs.length - validJobs.length
										}/${allJobs.length} job objects failed validation, keeping ${validJobs.length} valid`
									);
									const partial = {
										...normalizedParsed,
										jobs: validJobs
									};
									const validated = zodSchema.parse(partial);
									return { content: JSON.stringify(validated), usage };
								}
							}
						} catch {
							/* per-item fallback failed, fall through to original error */
						}
					}

					const errorMsg = zodError instanceof Error ? zodError.message : String(zodError);
					throw new Error(
						`Failed to parse JSON response from ${provider}: ${errorMsg}\nResponse was: ${responseContent.substring(
							0,
							500
						)}`,
						{ cause: zodError }
					);
				}
			}

			// For other providers, use withStructuredOutput (includeRaw for token usage).
			//
			// Gemini is sent a JSON Schema it can read instead of the zod schema, and
			// the reply is held to the zod schema here rather than by LangChain's
			// parser. See gemini-schema.ts.
			const options = { name: structuredOutput.name, includeRaw: true } as const;
			let raw: BaseMessage;
			let result: unknown;
			if (provider === 'gemini') {
				const reply = await chatModel
					.withStructuredOutput(geminiResponseSchema(zodSchema), options)
					.invoke(langChainMessages);
				raw = reply.raw;
				result = await parseStructuredReply(zodSchema, reply.parsed);
			} else {
				({ raw, parsed: result } = await chatModel
					.withStructuredOutput(zodSchema, options)
					.invoke(langChainMessages));
			}
			const usage = extractTokenUsage(raw);

			/**
			 * A null parse is a FAILED generation, and it used to be reported as a
			 * successful one: `JSON.stringify(null)` is the string "null", which was
			 * returned as content, saved to ai_chats with no error, and charged for.
			 * The caller then had a response that looked fine and wasn't — the
			 * assistant endpoint did `JSON.parse("null").reply` and 500'd, having
			 * already billed two credits for a turn that produced nothing.
			 *
			 * None of the schemas here are nullable, so a null parse never means
			 * "the model correctly answered null". It means the model returned no
			 * usable structured output — which is this error's whole subject.
			 *
			 * Usage rides along because the tokens were really spent (1783 output
			 * tokens on the turn that surfaced this) and the caller's error path is
			 * the only place left that can record them.
			 */
			if (result === null || result === undefined) {
				/**
				 * The finish reason belongs IN the message, because the message is all
				 * the log line and the `ai_chats.error` column will ever carry.
				 * Diagnosing the first occurrence without it took a replay harness and
				 * nine calls to reproduce; "MAX_TOKENS" would have said it outright.
				 *
				 * The output-token count is here for the same reason and reads as a
				 * contradiction without the explanation: a generation can stop at the
				 * cap having emitted a tenth of it, because Gemini's thinking tokens
				 * are charged against the same budget and counted in neither
				 * `output_tokens` nor anything else visible.
				 */
				const finish =
					(raw as { response_metadata?: { finishReason?: string } })?.response_metadata
						?.finishReason ?? 'unknown';
				const failure = new LLMOutputValidationError(
					`Failed to generate JSON matching ${structuredOutput.name}: ` +
						`${provider} returned no usable structured output ` +
						`(finish reason: ${finish}, ${usage?.outputTokens ?? 0} output tokens).`,
					provider,
					model
				);
				throw Object.assign(failure, { usage });
			}

			try {
				return { content: JSON.stringify(result), usage };
			} catch (stringifyError) {
				const errorMsg =
					stringifyError instanceof Error ? stringifyError.message : String(stringifyError);
				// Try to show a safe representation of the result
				let resultPreview = '[Unable to stringify result]';
				try {
					resultPreview = String(result).substring(0, 500);
				} catch {
					// If even String() fails, use generic message
				}
				throw new Error(
					`Failed to parse JSON response from LLM (${provider}/${model}): ${errorMsg}\nResponse was: ${resultPreview}`,
					{ cause: stringifyError }
				);
			}
		}

		// Regular text completion
		const result = await chatModel.invoke(langChainMessages);
		const responseContent = result.content;
		const usage = extractTokenUsage(result);

		if (typeof responseContent !== 'string') {
			throw new Error('Expected string response from LangChain model');
		}

		if (!responseContent) {
			throw new Error(`No content returned from ${provider}`);
		}

		return { content: responseContent, usage };
	} catch (error) {
		// handleLLMError classifies by inspecting the message and throws a NEW
		// typed error, which drops anything attached to the original. Token usage
		// is the one thing worth carrying across that: the provider bills a failed
		// call exactly like a successful one, and the caller's error path is the
		// only place left that can record what it cost.
		try {
			handleLLMError(error, provider, model);
		} catch (classified) {
			const usage = (error as { usage?: TokenUsage })?.usage;
			if (usage && typeof classified === 'object' && classified !== null) {
				Object.assign(classified, { usage });
			}
			throw classified;
		}
	}
}

/** The tools a call binds, and whether the model may call them. */
interface BoundTools {
	definitions: ToolDefinition[];
	choice: 'auto' | 'none';
}

/** The tools a call binds, or undefined for a call without any. */
function boundTools(options: ChatCompletionOptions): BoundTools | undefined {
	if (!options.tools?.length) return undefined;
	if (options.structuredOutput) {
		throw new Error(
			'A call cannot bind tools and ask for structured output at once: both providers ' +
				'implement structured output through tool calling.'
		);
	}
	return { definitions: options.tools, choice: options.toolChoice ?? 'auto' };
}

/** The text of a reply, which arrives as blocks when the model also called tools or thought. */
function replyText(content: BaseMessage['content']): string {
	if (typeof content === 'string') return content;
	return content
		.map((block) => ('text' in block && typeof block.text === 'string' ? block.text : ''))
		.join('');
}

/**
 * One call with tools bound. The result is the model's text and the calls it
 * made, in the order it made them.
 *
 * Every provider here takes the definitions in OpenAI's function shape and
 * hands the calls back parsed on `tool_calls`; one whose arguments did not
 * parse lands on `invalid_tool_calls` instead, and is failed here as the bad
 * generation it is rather than passed on as a call with no arguments.
 */
async function generateWithTools(
	chatModel: BaseChatModel,
	messages: BaseMessage[],
	tools: BoundTools,
	provider: string,
	model: string
): Promise<CompletionResult> {
	if (!chatModel.bindTools) {
		throw new Error(`The ${provider} model binding has no tool calling.`);
	}
	const bound = chatModel.bindTools(
		tools.definitions.map((tool) => ({
			type: 'function' as const,
			function: { name: tool.name, description: tool.description, parameters: tool.parameters }
		})),
		// Only when it says something: each provider's default is 'auto'.
		tools.choice === 'none' ? { tool_choice: 'none' } : undefined
	);
	const result = await bound.invoke(messages);
	const usage = extractTokenUsage(result);

	const invalid = result.invalid_tool_calls ?? [];
	if (invalid.length > 0) {
		const failure = new LLMOutputValidationError(
			`${provider} returned a tool call whose arguments are not JSON: ` +
				invalid.map((call) => `${call.name ?? '?'} (${call.error ?? 'unparseable'})`).join('; '),
			provider,
			model
		);
		throw Object.assign(failure, { usage });
	}

	const toolCalls: ToolCall[] = (result.tool_calls ?? []).map((call) => ({
		// Gemini's API numbers nothing; its binding makes an id up, and this
		// does the same for any provider that leaves it out, since the answer
		// has to name the call it answers.
		id: call.id ?? randomUUID(),
		name: call.name,
		args: call.args
	}));
	const content = replyText(result.content);
	if (toolCalls.length === 0 && !content) {
		throw new Error(`No content returned from ${provider}`);
	}
	// A round with calls forbidden is the reply, yet Gemini calls anyway now
	// and then, with mode NONE in the request (smoke case "a person the index
	// names", 2 in 3 on 2026-11-15; the request is byte-identical across the
	// langchain versions, so it is the model). Text beside the calls is still
	// the reply. Calls alone are a bad draw, retried like one, and not an
	// empty reply handed to the user.
	if (tools.choice === 'none' && toolCalls.length > 0) {
		if (content) return { content, usage };
		const failure = new LLMOutputValidationError(
			`${provider} called a tool on a round that allowed none, and wrote no reply: ` +
				toolCalls.map((call) => call.name).join(', '),
			provider,
			model
		);
		throw Object.assign(failure, { usage });
	}
	return {
		content,
		usage,
		...(toolCalls.length > 0 ? { toolCalls, providerData: result.additional_kwargs } : {})
	};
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

async function completeTracked(
	messages: ChatMessage[],
	options: ChatCompletionOptions,
	markCache: (use: 'hit' | 'off') => void
): Promise<CompletionResult> {
	const {
		model = config.llmModel,
		maxTokens = 8192,
		temperature = DEFAULT_TEMPERATURE,
		structuredOutput,
		provider
	} = options;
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
	try {
		await assertUnderDailyLimit();
	} catch (error) {
		if (!(error instanceof DailySpendLimitReached)) throw error;
		throw new LLMQuotaExceededError(error.message, provider || config.llmProvider, model);
	}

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
					if (usage) await recordSpend(ranOn, activeModel, usage);
					throw error;
				}
				if (result.usage) await recordSpend(ranOn, activeModel, result.usage);
				if (structuredOutput) {
					refuseSchemaEcho(
						result,
						structuredOutput.name,
						activeProvider || config.llmProvider,
						activeModel
					);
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
			shouldRetry: isRetryableError
		});
	} catch (primaryError) {
		const fallback = usableFallback(options.fallback, provider || config.llmProvider, model);
		if (!fallback || !isFallbackEligible(primaryError)) throw primaryError;

		/**
		 * The primary's failed attempts are not free, and they are not recorded
		 * anywhere: a provider bills a failed generation like a successful one, but
		 * `ai_chats` holds one row per call with one provider/model on it, and what
		 * that row ends up holding is whatever ANSWERED. So a call that failed over
		 * under-reports by whatever the primary burned. Bounded by how rare a
		 * failover is, and the alternative — a second row for a call the user made
		 * once — would corrupt every count that groups by prompt. The log line is
		 * where that spend is visible.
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
			throw primaryError;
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
