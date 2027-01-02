/**
 * The attempts a provider billed and that gave no usable answer, from the call to the
 * account they count for (SEC-010). They cost it no credits: they count against its
 * daily limit for failed calls. A provider that is down bills nothing, and nothing is
 * counted for that.
 *
 * The model and the ledger are mocks; the retries, the fallback and the credit
 * arithmetic are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { z } from 'zod';

vi.mock('#lib/tools/get-env.ts', () => ({ getEnv: vi.fn(() => 'test-api-key') }));
vi.mock('#lib/server/config.ts', () => ({
	config: {
		geminiApiKey: 'test-gemini-key',
		geminiThinkingLevel: 'MEDIUM',
		retryMaxAttempts: 2,
		retryInitialDelay: 1,
		retryMaxDelay: 1,
		llmCacheTTL: 60000,
		llmProvider: 'gemini',
		llmModel: 'gemini-3.8-flash'
	}
}));

const { invoke, chargeCredits, countFailedCredits, countHouseCall } = vi.hoisted(() => ({
	invoke: vi.fn(),
	chargeCredits: vi.fn(),
	countFailedCredits: vi.fn(),
	countHouseCall: vi.fn()
}));

vi.mock('@langchain/google-genai', () => ({
	ChatGoogleGenerativeAI: class ChatGoogleGenerativeAI {
		invoke = invoke;
		withStructuredOutput() {
			return { invoke: async () => structured(await invoke()) };
		}
	}
}));
vi.mock('../spend-limit.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../spend-limit.js')>()),
	holdDailySpend: async () => async () => undefined,
	recordSpend: async () => undefined
}));
vi.mock('#lib/server/billing/credits.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/billing/credits.ts')>()),
	chargeCredits,
	countFailedCredits,
	countHouseCall
}));

import { failedAttemptCounter } from '../failed-attempts';
import { asBackgroundWork } from '../background-work';
import { generateChatCompletionCharged } from '../charged';

/** What LangChain hands back for a structured call: the reply, and the reply read. */
const structured = (raw: AIMessage) => ({ raw, parsed: JSON.parse(raw.content as string) });

const billed = (content: unknown) =>
	new AIMessage({
		content: content as string,
		usage_metadata: { input_tokens: 9000, output_tokens: 3000, total_tokens: 12000 }
	});
/** An answer nobody can use: not text. */
const useless = () => billed([{ type: 'image_url', image_url: 'x' }]);
const outage = () => Object.assign(new Error('503 Service Unavailable'), { status: 503 });

const call = (userId: string | null = 'alex') =>
	generateChatCompletionCharged(userId, [{ role: 'user', content: 'hi' }], {
		provider: 'gemini',
		model: 'gemini-3.8-flash',
		cache: false,
		promptKey: 'translate_fields'
	});

/** An answer to a structured call that is retried: the schema's type names. */
const echoed = () => billed('{"cause":"string"}');
const structuredCall = () =>
	generateChatCompletionCharged('alex', [{ role: 'user', content: 'why' }], {
		provider: 'gemini',
		model: 'gemini-3.8-flash',
		fallback: { provider: 'gemini', model: 'gemini-2.5-flash' },
		cache: false,
		structuredOutput: { name: 'cause', schema: z.object({ cause: z.string() }) }
	});

const charges = () =>
	chargeCredits.mock.calls.map(([userId, credits, operation]) => ({ userId, credits, operation }));
const counted = () =>
	countFailedCredits.mock.calls.map(([userId, credits]) => ({ userId, credits }));

beforeEach(() => {
	invoke.mockReset();
	chargeCredits.mockReset().mockResolvedValue(undefined);
	countFailedCredits.mockReset().mockResolvedValue(false);
});

describe('a call that comes to nothing', () => {
	it('counts what the provider billed against the daily limit, and charges nothing', async () => {
		invoke.mockImplementation(async () => useless());
		await expect(call()).rejects.toThrow();

		expect(counted()).toEqual(
			Array(invoke.mock.calls.length).fill({ userId: 'alex', credits: expect.any(Number) })
		);
		expect(counted()[0].credits).toBeGreaterThan(0);
		expect(chargeCredits).not.toHaveBeenCalled();
	});

	// SEC-090: counted after the call, those sent together all ran out their retries.
	it('counts each attempt before the next one starts', async () => {
		const order: string[] = [];
		invoke.mockImplementation(async () => {
			order.push('attempt');
			return echoed();
		});
		countFailedCredits.mockImplementation(async () => {
			order.push('counted');
			return false;
		});
		await expect(structuredCall()).rejects.toThrow();
		expect(order).toEqual(['attempt', 'counted', 'attempt', 'counted', 'attempt', 'counted']);
	});

	it('stops at the daily limit: no other try, and no fallback', async () => {
		invoke.mockImplementation(async () => echoed());
		countFailedCredits.mockResolvedValue(true);
		await expect(structuredCall()).rejects.toThrow();
		expect(invoke).toHaveBeenCalledOnce();
	});

	it('counts apart what fails while matching or importing', async () => {
		invoke.mockImplementation(async () => useless());
		await expect(call()).rejects.toThrow();
		await expect(asBackgroundWork(() => call())).rejects.toThrow();
		const kinds = countFailedCredits.mock.calls.map(([, , opts]) => opts);
		expect(kinds[0]).toEqual({ background: false, costUsd: expect.any(Number) });
		expect(kinds.at(-1)).toEqual({ background: true, costUsd: expect.any(Number) });
	});

	it('counts nothing when the provider is down', async () => {
		invoke.mockRejectedValue(outage());
		await expect(call()).rejects.toThrow();
		expect(invoke.mock.calls.length).toBeGreaterThan(1);
		expect(countFailedCredits).not.toHaveBeenCalled();
		expect(chargeCredits).not.toHaveBeenCalled();
	});

	it('counts for nobody when the call was made for nobody', async () => {
		invoke.mockImplementation(async () => useless());
		await expect(call(null)).rejects.toThrow();
		expect(countFailedCredits).not.toHaveBeenCalled();
	});

	it('still ends in its own error when the count fails', async () => {
		invoke.mockImplementation(async () => useless());
		countFailedCredits.mockRejectedValue(new Error('redis is down'));
		await expect(call()).rejects.not.toThrow('redis is down');
	});
});

describe('an attempt for a job we pay for', () => {
	const attempt = {
		provider: 'groq',
		model: 'openai/gpt-oss-120b',
		usage: {
			inputTokens: 10_000,
			outputTokens: 0,
			totalTokens: 10_000,
			cachedInputTokens: 0,
			reasoningTokens: 0
		}
	};
	const count = failedAttemptCounter('alex', 'score_job_match', { onTheHouse: true })!;

	it('counts as ours, and never stops the call at the owner’s limit', async () => {
		countHouseCall.mockReset().mockResolvedValue(undefined);
		countFailedCredits.mockResolvedValue(true);
		expect(await count(attempt)).toBe(false);
		expect(countHouseCall).toHaveBeenCalledExactlyOnceWith('alex', expect.closeTo(0.0015, 6));
		expect(countFailedCredits).not.toHaveBeenCalled();
	});

	it('leaves the call alone when the count fails', async () => {
		countHouseCall.mockReset().mockRejectedValue(new Error('redis is down'));
		expect(await count(attempt)).toBe(false);
	});
});

describe('a call that is answered at last', () => {
	it('pays for the answer alone after an outage', async () => {
		invoke.mockRejectedValueOnce(outage()).mockResolvedValue(billed('An answer.'));
		expect(await call()).toBe('An answer.');
		expect(charges()).toEqual([
			{ userId: 'alex', credits: expect.any(Number), operation: 'ai_generation' }
		]);
		expect(countFailedCredits).not.toHaveBeenCalled();
	});
});

describe('a structured answer', () => {
	it('counts the useless draw before it, and charges the answer alone', async () => {
		invoke.mockResolvedValueOnce(echoed()).mockResolvedValue(billed('{"cause":"captcha"}'));
		expect(await structuredCall()).toEqual({ cause: 'captcha' });
		expect(counted()).toHaveLength(1);
		expect(charges()).toHaveLength(1);
	});
});
