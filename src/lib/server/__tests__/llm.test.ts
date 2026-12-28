import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, StructuredOutputConfig } from '../llm';
import { AIMessage } from '@langchain/core/messages';
import { z } from 'zod';

// Mock getEnv
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: vi.fn(() => 'test-api-key')
}));

// Mock config
vi.mock('../config', () => ({
	config: {
		groqApiKey: 'test-api-key',
		retryMaxAttempts: 3,
		retryInitialDelay: 1000,
		retryMaxDelay: 10000,
		llmCacheTTL: 3600000,
		llmProvider: 'groq',
		llmModel: 'openai/gpt-oss-120b'
	}
}));

// Create hoisted mocks for LangChain
const {
	mockGroqOptions,
	mockInvoke,
	mockWithStructuredOutput,
	mockGeminiInvoke,
	mockGeminiWithStructuredOutput,
	mockGeminiStructuredInvoke
} = vi.hoisted(() => ({
	mockGroqOptions: vi.fn(),
	mockInvoke: vi.fn(),
	mockWithStructuredOutput: vi.fn(),
	mockGeminiInvoke: vi.fn(),
	mockGeminiWithStructuredOutput: vi.fn(),
	mockGeminiStructuredInvoke: vi.fn()
}));

vi.mock('@langchain/google-genai', () => ({
	ChatGoogleGenerativeAI: class ChatGoogleGenerativeAI {
		constructor() {}
		async invoke(messages: unknown) {
			return mockGeminiInvoke(messages);
		}
		// Everything except Groq and Cerebras goes through withStructuredOutput,
		// so this is the path the writing model actually takes.
		withStructuredOutput(schema: unknown, options?: unknown) {
			mockGeminiWithStructuredOutput(schema, options);
			return { invoke: (m: unknown) => mockGeminiStructuredInvoke(m) };
		}
	}
}));

// Mock LangChain Groq
vi.mock('@langchain/groq', () => ({
	ChatGroq: class ChatGroq {
		constructor(options: unknown) {
			mockGroqOptions(options);
		}
		async invoke(messages: unknown) {
			return mockInvoke(messages);
		}
		withStructuredOutput(schema: unknown, options?: unknown) {
			return mockWithStructuredOutput(schema, options);
		}
	}
}));

import { generateChatCompletion, generateChatCompletionTracked } from '../llm';
import { llmCache } from '../llm/cache';
import { LLMRateLimitError, parseRetryAfterSeconds } from '../llm/langchain';
import { isRetryableError } from '../utils/retry';

describe('parseRetryAfterSeconds', () => {
	it.each([
		['Please try again in 75.36ms.', 1],
		['Please try again in 3.2s.', 4],
		['Please try again in 30s', 30],
		['Please try again in 5m19.3344s.', 320],
		['Please try again in 2h15m', 8100],
		['Please try again in 1h2m3s', 3723]
	])('reads %j as %i seconds', (message, seconds) => {
		expect(parseRetryAfterSeconds(message)).toBe(seconds);
	});

	it('returns undefined when the provider names no wait', () => {
		expect(parseRetryAfterSeconds('Rate limit exceeded')).toBeUndefined();
	});

	it("makes Groq's millisecond token-per-minute blip retryable", () => {
		// The real message that failed a matcher golden-set call on 2026-09-17.
		const message =
			'Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): ' +
			'Limit 250000, Used 223573, Requested 26741. Please try again in 75.36ms.';
		const error = new LLMRateLimitError(
			message,
			'groq',
			'openai/gpt-oss-120b',
			parseRetryAfterSeconds(message)
		);
		expect(isRetryableError(error)).toBe(true);
	});
});

describe('cached input tokens', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await llmCache.clear();
	});

	// Groq fills usage_metadata but omits `input_token_details` from it, putting
	// the cache read in the raw OpenAI-compatible shape on response_metadata
	// instead. Reading only the standard path scored every Groq call as
	// uncached, which is how 155M half-price tokens went unrecorded across an
	// entire month. Probed against the live API 2026-09-07.
	it('reads a Groq cache hit off response_metadata', async () => {
		mockInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'OK',
				usage_metadata: { input_tokens: 30090, output_tokens: 22, total_tokens: 30112 },
				response_metadata: {
					usage: {
						prompt_tokens: 30090,
						completion_tokens: 22,
						prompt_tokens_details: { cached_tokens: 29952 }
					}
				}
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'hi' }]);
		expect(result.usage?.cachedInputTokens).toBe(29952);
	});

	it('reports zero for a provider that says nothing about caching', async () => {
		mockInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'OK',
				usage_metadata: { input_tokens: 12, output_tokens: 3, total_tokens: 15 }
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'no cache' }]);
		expect(result.usage?.cachedInputTokens).toBe(0);
	});

	// The standard shape has to keep winning, or fixing Groq would quietly
	// re-break every provider that reports it where LangChain says to.
	it('still prefers the standard input_token_details path', async () => {
		mockInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'OK',
				usage_metadata: {
					input_tokens: 500,
					output_tokens: 5,
					total_tokens: 505,
					input_token_details: { cache_read: 400 }
				},
				response_metadata: { usage: { prompt_tokens_details: { cached_tokens: 111 } } }
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'both' }]);
		expect(result.usage?.cachedInputTokens).toBe(400);
	});
});

describe('reasoning tokens', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await llmCache.clear();
	});

	// @langchain/google-genai maps output_tokens to candidatesTokenCount and
	// reports the thoughts only in total_tokens. Summing input and output, as
	// this used to, lost them without a trace.
	it("recovers Gemini's thinking from the gap in its total", async () => {
		mockGeminiInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'A letter.',
				usage_metadata: { input_tokens: 1000, output_tokens: 958, total_tokens: 9177 }
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'think' }], {
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		});
		expect(result.usage).toMatchObject({
			inputTokens: 1000,
			outputTokens: 958,
			reasoningTokens: 7219,
			// Thinking is charged like any other token: see TokenUsage.totalTokens.
			totalTokens: 9177
		});
	});

	// OpenAI's convention counts reasoning inside output_tokens. Taking it out
	// keeps output and reasoning disjoint, so pricing both at the output rate
	// charges each token once.
	it('takes reported reasoning out of the output it is part of', async () => {
		mockInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'OK',
				usage_metadata: {
					input_tokens: 50,
					output_tokens: 300,
					total_tokens: 350,
					output_token_details: { reasoning: 280 }
				}
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'reported' }]);
		expect(result.usage).toMatchObject({
			outputTokens: 20,
			reasoningTokens: 280,
			totalTokens: 350
		});
	});

	it('reports zero when the counts add up to the total', async () => {
		mockInvoke.mockResolvedValueOnce(
			new AIMessage({
				content: 'OK',
				usage_metadata: { input_tokens: 12, output_tokens: 3, total_tokens: 15 }
			})
		);

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'plain' }]);
		expect(result.usage?.reasoningTokens).toBe(0);
		expect(result.usage?.outputTokens).toBe(3);
	});
});

describe('generateChatCompletion', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		// Clear LLM cache to prevent cache hits affecting tests
		await llmCache.clear();
	});

	it('should generate chat completion with default options', async () => {
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'You are a helpful assistant' },
			{ role: 'user', content: 'Hello' }
		];

		// Mock LangChain response (returns AIMessage)
		mockInvoke.mockResolvedValueOnce(new AIMessage('Hi there! How can I help you?'));

		const result = await generateChatCompletion(messages);

		expect(result).toBe('Hi there! How can I help you?');
		expect(mockInvoke).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ content: 'You are a helpful assistant' }),
				expect.objectContaining({ content: 'Hello' })
			])
		);
	});

	it('should use custom options', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		mockInvoke.mockResolvedValueOnce(new AIMessage('Response'));

		await generateChatCompletion(messages, {
			model: 'custom-model',
			maxTokens: 1024,
			temperature: 0.5
		});

		expect(mockGroqOptions).toHaveBeenCalledWith(
			expect.objectContaining({ model: 'custom-model', maxTokens: 1024, temperature: 0.5 })
		);
	});

	it('should include structured output using Zod schema', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Extract data' }];

		const structuredOutput: StructuredOutputConfig = {
			name: 'test_schema',
			schema: z.object({
				name: z.string()
			})
		};

		// For Groq provider, structured output uses JSON mode (invoke returns JSON string)
		mockInvoke.mockResolvedValueOnce(new AIMessage('{"name": "test"}'));

		const result = await generateChatCompletion(messages, { structuredOutput });

		// Should return parsed JSON object, not string
		expect(result).toEqual({ name: 'test' });
		expect(mockInvoke).toHaveBeenCalled();
	});

	it('should throw error if no content is returned', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		// Mock empty response
		mockInvoke.mockResolvedValueOnce(new AIMessage(''));

		await expect(generateChatCompletion(messages)).rejects.toThrow('No content returned from groq');
	});

	it('should throw error if response is not a string', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		// Mock non-string response
		mockInvoke.mockResolvedValueOnce({ content: ['array', 'content'] });

		await expect(generateChatCompletion(messages)).rejects.toThrow(
			'Expected string response from LangChain model'
		);
	});

	it('should handle multi-turn conversations', async () => {
		const messages: ChatMessage[] = [
			{ role: 'system', content: 'You are helpful' },
			{ role: 'user', content: "What's 2+2?" },
			{ role: 'assistant', content: '4' },
			{ role: 'user', content: "What's 3+3?" }
		];

		mockInvoke.mockResolvedValueOnce(new AIMessage('6'));

		const result = await generateChatCompletion(messages);

		expect(result).toBe('6');
		expect(mockInvoke).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ content: 'You are helpful' }),
				expect.objectContaining({ content: "What's 2+2?" }),
				expect.objectContaining({ content: '4' }),
				expect.objectContaining({ content: "What's 3+3?" })
			])
		);
	});

	// A large system prompt used to be deleted and glued onto the FIRST user
	// message on Gemini, on the belief that systemInstruction was capped at 1000
	// characters. Every writing prompt we send is far larger than that, so Gemini
	// was receiving no system message at all — and once threads became real
	// conversations, "first user message" was the oldest turn, which would have
	// buried the whole context block mid-thread.
	describe('Gemini system messages', () => {
		it('keeps a large system message intact instead of merging it', async () => {
			const systemPrompt = 'S'.repeat(5000);
			const messages: ChatMessage[] = [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: 'Oldest turn' },
				{ role: 'assistant', content: 'A reply' },
				{ role: 'user', content: 'Newest turn' }
			];

			mockGeminiInvoke.mockResolvedValueOnce(new AIMessage('ok'));

			const result = await generateChatCompletion(messages, {
				provider: 'gemini',
				model: 'gemini-2.5-pro'
			});

			expect(result).toBe('ok');
			const sent = mockGeminiInvoke.mock.calls[0][0];
			expect(sent).toHaveLength(4);
			expect(sent[0].getType()).toBe('system');
			expect(sent[0].content).toBe(systemPrompt);
			// The oldest turn must stay exactly what the applicant said.
			expect(sent[1].content).toBe('Oldest turn');
			expect(sent[3].content).toBe('Newest turn');
		});
	});

	it('should propagate API errors', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		mockInvoke.mockRejectedValueOnce(new Error('API Error'));

		await expect(generateChatCompletion(messages)).rejects.toThrow('API Error');
	});

	it('should handle empty message content', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: '' }];

		mockInvoke.mockResolvedValueOnce(new AIMessage('Please provide a message.'));

		const result = await generateChatCompletion(messages);

		expect(result).toBe('Please provide a message.');
	});

	it('should throw descriptive error for invalid JSON when structuredOutput provided', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Extract data' }];

		const structuredOutput: StructuredOutputConfig = {
			name: 'test',
			schema: z.object({
				name: z.string()
			})
		};

		// For Groq provider, mock invalid JSON response
		mockInvoke.mockResolvedValueOnce(new AIMessage('This is not valid JSON'));

		await expect(generateChatCompletion(messages, { structuredOutput })).rejects.toThrow(
			/Failed to parse JSON response[\s\S]*Response was:/
		);
	});

	it('should use cache for repeated requests', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test caching' }];

		mockInvoke.mockResolvedValueOnce(new AIMessage('Cached response'));

		// First call
		const result1 = await generateChatCompletion(messages);
		expect(result1).toBe('Cached response');
		expect(mockInvoke).toHaveBeenCalledTimes(1);

		// Second call - should use cache
		const result2 = await generateChatCompletion(messages);
		expect(result2).toBe('Cached response');
		expect(mockInvoke).toHaveBeenCalledTimes(1); // Still 1, not called again
	});

	// A golden run stops on a copy, and a null `usage` cannot tell it one: this
	// mocked model reports no usage either. See CompletionResult.fromCache.
	it('marks the answer the cache gave, and not the one the model gave', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Asked twice' }];
		mockInvoke.mockResolvedValueOnce(new AIMessage('Answered once'));

		const real = await generateChatCompletionTracked(messages);
		const copy = await generateChatCompletionTracked(messages);

		expect(real).toMatchObject({ content: 'Answered once', usage: null });
		expect(real.fromCache).toBeUndefined();
		expect(copy).toMatchObject({ content: 'Answered once', usage: null, fromCache: true });
		expect(mockInvoke).toHaveBeenCalledTimes(1);
	});

	// A writing call runs because someone asked for a text, and a repeat of it
	// asks for a different one. See ChatCompletionOptions.cache.
	it('asks the model every time when the caller turns the cache off', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Write it again' }];
		mockInvoke
			.mockResolvedValueOnce(new AIMessage('First draft'))
			.mockResolvedValueOnce(new AIMessage('Second draft'));

		expect(await generateChatCompletion(messages, { cache: false })).toBe('First draft');
		expect(await generateChatCompletion(messages, { cache: false })).toBe('Second draft');
		expect(mockInvoke).toHaveBeenCalledTimes(2);
	});

	it('neither reads nor writes the cache for a call that turned it off', async () => {
		const get = vi.spyOn(llmCache, 'get');
		const set = vi.spyOn(llmCache, 'set');
		mockInvoke.mockResolvedValueOnce(new AIMessage('Uncached'));
		try {
			await generateChatCompletion([{ role: 'user', content: 'Not kept' }], { cache: false });

			expect(get).not.toHaveBeenCalled();
			expect(set).not.toHaveBeenCalled();
		} finally {
			get.mockRestore();
			set.mockRestore();
		}
	});

	// Otherwise saying `cache: true` out loud would split the cache in two.
	it('shares entries between a call that passes cache: true and one that leaves it out', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Same key' }];
		mockInvoke.mockResolvedValueOnce(new AIMessage('Kept'));

		await generateChatCompletion(messages);
		expect(await generateChatCompletion(messages, { cache: true })).toBe('Kept');
		expect(mockInvoke).toHaveBeenCalledTimes(1);
	});

	it('should handle rate limit errors with enhanced messages', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		const rateLimitError = new Error(
			'Rate limit exceeded. Please try again in 5m30s. Limit 500000, Used 495000, Requested 10000'
		);
		mockInvoke.mockRejectedValueOnce(rateLimitError);

		await expect(generateChatCompletion(messages)).rejects.toThrow(
			/🚫 Rate limit exceeded for groq/
		);
	});

	it('should handle quota exceeded errors', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		const quotaError = new Error('402: Insufficient balance');
		mockInvoke.mockRejectedValueOnce(quotaError);

		await expect(generateChatCompletion(messages)).rejects.toThrow(
			/💳 Quota\/balance exceeded for groq/
		);
	});

	it('should handle authentication errors', async () => {
		const messages: ChatMessage[] = [{ role: 'user', content: 'Test' }];

		const authError = new Error('401: Invalid API key');
		mockInvoke.mockRejectedValueOnce(authError);

		await expect(generateChatCompletion(messages)).rejects.toThrow(
			/🔐 Authentication failed for groq/
		);
	});
});

/**
 * A structured generation that produced nothing usable.
 *
 * `withStructuredOutput` resolves `parsed: null` when the model returns no
 * valid structured output, and `JSON.stringify(null)` is the string "null" —
 * which used to be returned as successful content. It was saved to ai_chats
 * with no error, charged for, and then crashed the assistant endpoint, which
 * did `JSON.parse("null").reply`. The user saw "Internal Error" for a turn
 * that had already spent 1783 output tokens.
 *
 * None of the schemas here are nullable, so a null parse never means the model
 * correctly answered null.
 */
describe('a null structured parse', () => {
	const schema = z.object({ reply: z.string() });
	const structuredOutput: StructuredOutputConfig = {
		name: 'personal_agent_chat_capable',
		schema
	};
	const messages: ChatMessage[] = [{ role: 'user', content: 'hi' }];

	beforeEach(async () => {
		await llmCache.clear();
		vi.clearAllMocks();
	});

	it("fails the call instead of returning the string 'null'", async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({
			raw: new AIMessage({
				content: '',
				usage_metadata: {
					input_tokens: 17496,
					output_tokens: 1783,
					total_tokens: 19279
				}
			}),
			parsed: null
		});

		await expect(
			generateChatCompletion(messages, {
				structuredOutput,
				provider: 'gemini',
				model: 'gemini-2.5-pro'
			})
		).rejects.toThrow(/no usable structured output/i);
	});

	it('carries the tokens the failed call really spent', async () => {
		// The provider bills a failed structured call exactly like a successful
		// one, and the caller's error path is the only place left that can record
		// it — the usual save happens after a return that never comes.
		mockGeminiStructuredInvoke.mockResolvedValue({
			raw: new AIMessage({
				content: '',
				usage_metadata: {
					input_tokens: 17496,
					output_tokens: 1783,
					total_tokens: 19279
				}
			}),
			parsed: null
		});

		const err = await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		}).catch((e) => e);

		expect(err.usage).toMatchObject({
			inputTokens: 17496,
			outputTokens: 1783
		});
	});

	it('names the finish reason, because that is the whole diagnosis', async () => {
		// The message is all the log line and `ai_chats.error` will ever carry.
		// MAX_TOKENS with a small output count looks like a contradiction and is
		// not: Gemini's thinking tokens are charged against the same cap and
		// appear in neither `output_tokens` nor anywhere else. Without this in the
		// message, diagnosing it took a replay harness and nine calls.
		mockGeminiStructuredInvoke.mockResolvedValue({
			raw: new AIMessage({
				content: '{"reply": "I can do that. I have prepared two propos',
				response_metadata: { finishReason: 'MAX_TOKENS' },
				usage_metadata: {
					input_tokens: 18022,
					output_tokens: 958,
					total_tokens: 26199
				}
			}),
			parsed: null
		});

		const err = await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		}).catch((e) => e);

		expect(err.message).toMatch(/finish reason: MAX_TOKENS/);
		expect(err.message).toMatch(/958 output tokens/);
	});

	it('says so when the provider gave no finish reason at all', async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({
			raw: new AIMessage({
				content: '',
				usage_metadata: { input_tokens: 10, output_tokens: 0, total_tokens: 10 }
			}),
			parsed: null
		});

		const err = await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		}).catch((e) => e);

		expect(err.message).toMatch(/finish reason: unknown/);
	});

	it('still returns a valid parse untouched', async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({
			raw: new AIMessage({
				content: '',
				usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }
			}),
			parsed: { reply: 'Here you go.' }
		});

		// With structuredOutput, this overload resolves to the parsed object.
		const result = await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		});
		expect(result).toEqual({ reply: 'Here you go.' });
	});
});

/**
 * Gemini's `responseSchema` takes one `type` per node, and zod 4.5 began writing
 * `z.string().nullable()` as `"type": ["string", "null"]`. Every structured
 * Gemini call failed on it, so Gemini is now sent a JSON Schema converted for
 * it, and the reply is held to the zod schema here instead of by LangChain.
 * See llm/gemini-schema.ts.
 */
describe('a structured Gemini call', () => {
	const schema = z.object({
		reply: z.string(),
		note: z.string().nullable(),
		tone: z.string().default('plain')
	});
	const structuredOutput: StructuredOutputConfig = { name: 'personal_agent_chat_capable', schema };
	const messages: ChatMessage[] = [{ role: 'user', content: 'hi' }];
	const raw = new AIMessage({
		content: '',
		usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }
	});

	beforeEach(async () => {
		await llmCache.clear();
		vi.clearAllMocks();
	});

	it('is sent a JSON Schema with no type lists, not the zod schema', async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({ raw, parsed: { reply: 'Hi.', note: null } });

		await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		});

		const [sent] = mockGeminiWithStructuredOutput.mock.calls[0];
		expect(sent).not.toBeInstanceOf(z.ZodType);
		expect(JSON.stringify(sent)).not.toMatch(/"type":\[/);
		expect((sent as { properties: Record<string, unknown> }).properties.note).toEqual({
			anyOf: [{ type: 'string' }, { type: 'null' }]
		});
	});

	it("returns zod's reading of the reply, defaults included", async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({ raw, parsed: { reply: 'Hi.', note: null } });

		const result = await generateChatCompletion(messages, {
			structuredOutput,
			provider: 'gemini',
			model: 'gemini-2.5-pro'
		});
		expect(result).toEqual({ reply: 'Hi.', note: null, tone: 'plain' });
	});

	// LangChain's zod parser turned a reply that broke the schema into a null
	// parse, which fails as no usable structured output. Checking it here must
	// fail it the same way, not hand the caller a reply of the wrong shape.
	it('fails a reply the schema rejects, as the zod parser did', async () => {
		mockGeminiStructuredInvoke.mockResolvedValue({ raw, parsed: { reply: 42, note: null } });

		await expect(
			generateChatCompletion(messages, {
				structuredOutput,
				provider: 'gemini',
				model: 'gemini-2.5-pro'
			})
		).rejects.toThrow(/no usable structured output/i);
	});
});
