import { describe, expect, it } from 'vitest';
import { createCerebrasModel } from '../cerebras';

/**
 * What goes into the request body. `invocationParams` is what the wrapper
 * spreads into `chat.completions.create`, so asserting on it needs no network.
 */
function params(model: string, maxTokens = 512) {
	return createCerebrasModel({
		apiKey: 'test-key',
		model,
		temperature: 0,
		maxTokens
	}).invocationParams({} as never) as Record<string, unknown>;
}

describe('createCerebrasModel', () => {
	it('sends the token cap as max_completion_tokens', () => {
		expect(params('gpt-oss-120b', 300).max_completion_tokens).toBe(300);
	});

	it('caps reasoning at low on a gpt-oss model', () => {
		expect(params('gpt-oss-120b').reasoning_effort).toBe('low');
	});

	it('sends no reasoning setting to a model that does not reason', () => {
		expect(params('llama3.1-8b')).not.toHaveProperty('reasoning_effort');
	});

	it('still passes the response format a call asks for', () => {
		const model = createCerebrasModel({
			apiKey: 'test-key',
			model: 'gpt-oss-120b',
			temperature: 0,
			maxTokens: 100
		});
		const p = model.invocationParams({
			response_format: { type: 'json_object' }
		} as never) as Record<string, unknown>;
		expect(p.response_format).toEqual({ type: 'json_object' });
		expect(p.reasoning_effort).toBe('low');
	});
});
