/**
 * What a call takes and what it gives back.
 */
import { z } from 'zod';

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
	/**
	 * Told of each attempt that was billed and came to nothing, as it happens.
	 * True ends the call there, with neither another try nor the fallback: whoever
	 * pays for it has had its failures for today (llm/failed-attempts.ts).
	 */
	onFailedAttempt?: (attempt: FailedAttempt) => Promise<boolean>;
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

/** An attempt that gave no usable answer and that the provider billed. */
export interface FailedAttempt {
	provider: string;
	model: string;
	usage: TokenUsage;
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
