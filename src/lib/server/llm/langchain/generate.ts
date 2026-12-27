/**
 * One call to one model: text, structured output or tools.
 */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { type BaseMessage, HumanMessage } from '@langchain/core/messages';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recordSentMessages } from '../trace';
import { geminiResponseSchema, parseStructuredReply } from '../gemini-schema';
import { config } from '#lib/server/config.ts';
import { LLMOutputValidationError, handleLLMError } from './errors.js';
import type {
	TokenUsage,
	ChatMessage,
	StructuredOutputConfig,
	CompletionResult,
	ToolDefinition,
	ChatCompletionOptions,
	ToolCall
} from './types.js';
import { createLangChainModel, convertMessages } from './model.js';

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
export async function generateWithLangChain(
	messages: ChatMessage[],
	model: string,
	maxTokens: number,
	temperature: number,
	structuredOutput?: StructuredOutputConfig,
	providerOverride?: string,
	tools?: BoundTools
): Promise<CompletionResult> {
	const provider = providerOverride || config.llmProvider;
	// What the provider billed for the reply, as soon as there is one, so an
	// error about what it says can carry it.
	let usage: TokenUsage | null = null;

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
					lastMessage.content =
						lastMessage.content +
						'\n\nIMPORTANT: Output ONLY a valid JSON object with actual DATA values. ' +
						'Do NOT output a JSON Schema definition. Do NOT include $ref, definitions, type declarations, or schema metadata. ' +
						'Just output the extracted data as JSON.';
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
				usage = extractTokenUsage(result);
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
			usage = extractTokenUsage(raw);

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
		usage = extractTokenUsage(result);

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
			const spent = (error as { usage?: TokenUsage | null })?.usage ?? usage;
			if (spent && typeof classified === 'object' && classified !== null) {
				Object.assign(classified, { usage: spent });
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
export function boundTools(options: ChatCompletionOptions): BoundTools | undefined {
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
		throw Object.assign(new Error(`No content returned from ${provider}`), { usage });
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
