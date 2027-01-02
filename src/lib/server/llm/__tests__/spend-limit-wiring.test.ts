/**
 * generateChatCompletionTracked and the daily spend ceiling: refused before the
 * provider is called, and each answered attempt tallied as the model that ran.
 * The ceiling itself is tested in spend-limit.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: vi.fn(() => 'test-api-key')
}));

vi.mock('#lib/server/config.ts', () => ({
	config: {
		geminiApiKey: 'test-gemini-key',
		geminiThinkingLevel: 'MEDIUM',
		retryMaxAttempts: 1,
		retryInitialDelay: 1,
		retryMaxDelay: 1,
		llmCacheTTL: 60000,
		llmProvider: 'gemini',
		llmModel: 'gemini-3.8-flash'
	}
}));

const { invoke, hold, release, recordSpend } = vi.hoisted(() => ({
	invoke: vi.fn(),
	hold: vi.fn(),
	release: vi.fn(),
	recordSpend: vi.fn()
}));

vi.mock('@langchain/google-genai', () => ({
	ChatGoogleGenerativeAI: class ChatGoogleGenerativeAI {
		invoke = invoke;
	}
}));

vi.mock('../spend-limit.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../spend-limit.js')>()),
	holdDailySpend: hold,
	recordSpend
}));

import { DailySpendLimitReached } from '../spend-limit.js';
import { generateChatCompletionTracked, LLMQuotaExceededError } from '../langchain';

const call = () =>
	generateChatCompletionTracked([{ role: 'user', content: 'hi' }], {
		provider: 'gemini',
		model: 'gemini-3.8-flash',
		cache: false
	});

beforeEach(() => {
	invoke.mockReset().mockResolvedValue(
		new AIMessage({
			content: 'An answer.',
			usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }
		})
	);
	release.mockReset().mockResolvedValue(undefined);
	hold.mockReset().mockResolvedValue(release);
	recordSpend.mockReset().mockResolvedValue(undefined);
});

describe('the spend ceiling in generateChatCompletionTracked', () => {
	it('refuses as a quota error without calling the provider', async () => {
		hold.mockRejectedValue(new DailySpendLimitReached(26, 25));
		await expect(call()).rejects.toBeInstanceOf(LLMQuotaExceededError);
		await expect(call()).rejects.toThrow(/Daily AI spending limit reached/);
		expect(invoke).not.toHaveBeenCalled();
		expect(recordSpend).not.toHaveBeenCalled();
	});

	it('tallies an answered call once, as the provider and model that ran', async () => {
		await call();
		expect(recordSpend).toHaveBeenCalledTimes(1);
		expect(recordSpend).toHaveBeenCalledWith(
			'gemini',
			'gemini-3.8-flash',
			expect.objectContaining({ inputTokens: 10, outputTokens: 5 })
		);
	});

	it('holds what the call may cost, and lets go once it is tallied', async () => {
		await call();
		expect(hold).toHaveBeenCalledTimes(1);
		// 8,192 tokens of answer and as many of thinking, at $3.75 a million or more.
		expect(hold.mock.calls[0][0]).toBeGreaterThan(0.06);
		expect(release).toHaveBeenCalledTimes(1);
		expect(release.mock.invocationCallOrder[0]).toBeGreaterThan(
			recordSpend.mock.invocationCallOrder[0]
		);
	});

	it('lets go of a call that failed', async () => {
		invoke.mockRejectedValue(new Error('provider down'));
		await expect(call()).rejects.toThrow();
		expect(release).toHaveBeenCalledTimes(1);
	});
});
