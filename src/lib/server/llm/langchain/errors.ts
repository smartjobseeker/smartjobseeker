/**
 * What can go wrong with a call, and what a provider's error is turned into.
 */
import { recordProviderRefusal } from '../provider-refusals.js';
import { isRetryableError } from '#lib/server/utils/retry.ts';
import { withoutQuotedAnswer } from '#lib/server/monitoring/quoted-answers.ts';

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
	'bad gateway',
	// The provider could not be reached at all. The OpenAI-style SDKs (Groq,
	// Cerebras, OpenAI) say exactly this once their own retries are spent, with
	// no status: on 2026-12-18 a Groq that refused connections failed an
	// extraction outright while a funded fallback sat unused.
	'connection error',
	'request timed out'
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

export function handleLLMError(error: unknown, provider: string, model: string): never {
	const originalMessage = error instanceof Error ? error.message : String(error);
	const messageLower = originalMessage.toLowerCase();

	// Brief error log - full details are stored in ai_chat.error field
	const loggedMessage = withoutQuotedAnswer(originalMessage);
	const truncatedMessage =
		loggedMessage.length > 150 ? loggedMessage.substring(0, 150) + '...' : loggedMessage;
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
