/**
 * The attempts a provider billed and that gave no usable answer, from the call to the
 * account that pays for them (SEC-010). A provider that is down bills nothing, and
 * nobody is charged for that.
 *
 * The model and the ledger are mocks; the retries, the fallback and the credit
 * arithmetic are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';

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

const { invoke, chargeCredits } = vi.hoisted(() => ({ invoke: vi.fn(), chargeCredits: vi.fn() }));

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
	assertUnderDailyLimit: async () => undefined,
	recordSpend: async () => undefined
}));
vi.mock('#lib/server/billing/credits.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/billing/credits.ts')>()),
	chargeCredits
}));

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

const charges = () =>
	chargeCredits.mock.calls.map(([userId, credits, operation, description, metadata]) => ({
		userId,
		credits,
		operation,
		description,
		failed: (metadata as { failed?: boolean }).failed ?? false
	}));

beforeEach(() => {
	invoke.mockReset();
	chargeCredits.mockReset().mockResolvedValue(undefined);
});

describe('a call that comes to nothing', () => {
	it('is charged for what the provider billed', async () => {
		invoke.mockImplementation(async () => useless());
		await expect(call()).rejects.toThrow();

		expect(charges()).toEqual(
			Array(invoke.mock.calls.length).fill({
				userId: 'alex',
				credits: expect.any(Number),
				operation: 'ai_generation',
				description: 'translate_fields, failed attempt (12000 tokens)',
				failed: true
			})
		);
		expect(charges()[0].credits).toBeGreaterThan(0);
	});

	it('costs nothing when the provider is down', async () => {
		invoke.mockRejectedValue(outage());
		await expect(call()).rejects.toThrow();
		expect(invoke.mock.calls.length).toBeGreaterThan(1);
		expect(chargeCredits).not.toHaveBeenCalled();
	});

	it('charges nobody when the call was made for nobody', async () => {
		invoke.mockImplementation(async () => useless());
		await expect(call(null)).rejects.toThrow();
		expect(chargeCredits).not.toHaveBeenCalled();
	});

	it('still ends in its own error when the charge fails', async () => {
		invoke.mockImplementation(async () => useless());
		chargeCredits.mockRejectedValue(new Error('database is down'));
		await expect(call()).rejects.not.toThrow('database is down');
	});
});

describe('a call that is answered at last', () => {
	it('pays for the answer alone after an outage', async () => {
		invoke.mockRejectedValueOnce(outage()).mockResolvedValue(billed('An answer.'));
		expect(await call()).toBe('An answer.');
		expect(charges().map((c) => c.failed)).toEqual([false]);
	});
});

describe('a structured answer', () => {
	it('is charged for each draw, the echoed schema and the answer after it', async () => {
		const { generateChatCompletionTracked } = await import('../langchain');
		const { chargeFailedAttempts, failedAttemptsOf } = await import('../failed-attempts');
		const { z } = await import('zod');
		invoke
			.mockResolvedValueOnce(billed('{"cause":"string"}'))
			.mockResolvedValue(billed('{"cause":"captcha"}'));

		const result = await generateChatCompletionTracked([{ role: 'user', content: 'why' }], {
			provider: 'gemini',
			model: 'gemini-3.8-flash',
			cache: false,
			structuredOutput: { name: 'cause', schema: z.object({ cause: z.string() }) }
		});

		expect(JSON.parse(result.content)).toEqual({ cause: 'captcha' });
		expect(failedAttemptsOf(result)).toEqual([
			{
				provider: 'gemini',
				model: 'gemini-3.8-flash',
				usage: expect.objectContaining({ totalTokens: 12000 })
			}
		]);
		expect(await chargeFailedAttempts('alex', result, 'cause')).toBeGreaterThan(0);
		expect(charges().map((c) => c.failed)).toEqual([true]);
	});
});
