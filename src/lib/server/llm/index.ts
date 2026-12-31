/**
 * LLM utilities for chat completions
 * This file re-exports the LangChain-based implementation for backward compatibility
 */

// Explicit import for local use in isFatalLLMError (re-exports don't create
// local bindings in ESM, which causes ReferenceError at runtime with tsx/esbuild)
import { LLMAuthenticationError, LLMQuotaExceededError, LLMRateLimitError } from './langchain.js';
import { DailySpendLimitReached } from './spend-limit.js';

export {
	type ChatCompletionOptions,
	type ChatMessage,
	type CompletionResult,
	generateChatCompletion,
	generateChatCompletionTracked,
	isFallbackEligible,
	isLLMOutputValidationMessage,
	LLM_OUTPUT_VALIDATION_PATTERNS,
	LLMAuthenticationError,
	LLMError,
	LLMOutputValidationError,
	LLMQuotaExceededError,
	LLMRateLimitError,
	type StructuredOutputConfig,
	type TokenUsage,
	type ToolCall,
	type ToolDefinition
} from './langchain.js';

export { extractionFallback, type FallbackTarget, writingFallback } from './fallback.js';

export { llmCache } from './cache.js';

export { cosineSimilarity, embed, embedBatch, isEmbeddingConfigured } from './embeddings.js';

// Re-export zod so worker code in `cloud/` shares the same module identity
// as langchain.ts when building structured-output schemas. Importing zod
// directly from `cloud/` would resolve to a different node_modules tree,
// producing "Two different types with this name exist" errors.
export { z } from 'zod';

/**
 * No call was made: the account may cause no spend now, its plan used up for one.
 * The message is for its owner. Not in `isFatalLLMError`, which stops work for
 * everyone, where this is about one account.
 */
export class SpendBlockedError extends Error {
	override name = 'SpendBlockedError';
}

/**
 * Check if an error is a fatal LLM error that should stop processing.
 * Fatal errors: quota exceeded, authentication failure, rate limiting.
 */
export function isFatalLLMError(error: unknown): boolean {
	return (
		error instanceof LLMRateLimitError ||
		error instanceof LLMQuotaExceededError ||
		error instanceof LLMAuthenticationError ||
		error instanceof DailySpendLimitReached
	);
}
