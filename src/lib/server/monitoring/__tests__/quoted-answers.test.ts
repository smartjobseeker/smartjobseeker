/**
 * What an error says about the model's answer, once it leaves the process.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('SENTRY_DSN', 'http://key@127.0.0.1:9/1'));

import { withRetry } from '#lib/server/utils/retry.ts';
import { errorTracker } from '../error-tracker';
import {
	stackWithoutQuotedAnswer,
	withoutQuotedAnswer,
	withoutQuotedAnswers
} from '../quoted-answers';
import { initSentry, Sentry } from '../sentry';

const PRIVATE = 'Alex has been out of work since a burnout';
const refused =
	'400 {"error":{"message":"Failed to validate JSON.","code":"json_validate_failed",' +
	`"failed_generation":"{\\"summary\\": \\"${PRIVATE}\\"}"}}`;

describe('withoutQuotedAnswer', () => {
	it.each([
		['a refusal', refused, 'json_validate_failed'],
		['one inside another message', JSON.stringify({ said: refused }), 'json_validate_failed'],
		['a parser', `Failed to parse. Text: "${PRIVATE}". Error: x`, 'Failed to parse'],
		['a list parser', `Could not parse output: ${PRIVATE}`, 'Could not parse output'],
		['an envelope', `unrecognised skills envelope: {"a":"${PRIVATE}"}`, 'skills envelope']
	])('cuts %s where the quote starts', (_what, message, kept) => {
		expect(withoutQuotedAnswer(message)).toContain(kept);
		expect(withoutQuotedAnswer(message)).not.toContain(PRIVATE);
	});

	it('leaves any other message, and what is not text', () => {
		const other = '429 rate limit reached, try again in 3s';
		expect(withoutQuotedAnswer(other)).toBe(other);
		const when = new Date();
		expect(withoutQuotedAnswers({ n: 1, when, list: [other, null] })).toEqual({
			n: 1,
			when,
			list: [other, null]
		});
	});

	it('keeps the frames of a stack', () => {
		const stack = stackWithoutQuotedAnswer(new Error(refused));
		expect(stack).toContain('quoted-answers.test');
		expect(stack).not.toContain(PRIVATE);

		const changed = new Error(refused);
		changed.message = 'The call failed';
		expect(stackWithoutQuotedAnswer(changed)).not.toContain(PRIVATE);
	});
});

describe('an answer refused on every attempt', () => {
	const events: unknown[] = [];
	const logged: unknown[] = [];

	beforeAll(() => {
		for (const level of ['error', 'warn'] as const) {
			vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
		}
		initSentry('script');
		Sentry.getClient()!.on('beforeSendEvent', (event) => void events.push(event));
	});
	afterAll(async () => {
		await Sentry.close(0);
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it('is in neither the event, the retries under it nor the log', async () => {
		const call = withRetry(() => Promise.reject(new Error(refused)), {
			maxAttempts: 2,
			initialDelay: 1
		});
		// Whoever asked still gets the whole error: the call's own record keeps it.
		await expect(call).rejects.toThrow(PRIVATE);
		errorTracker.logError('Generation failed', new Error('no answer'), {
			metadata: { cause: refused }
		});

		await vi.waitFor(() => expect(events).toHaveLength(2));
		const sent = JSON.stringify(events);
		expect(sent).toContain('Retry attempt 1/2');
		expect(sent).toContain('json_validate_failed');
		expect(sent).not.toContain(PRIVATE);
		expect(JSON.stringify(logged)).toContain('json_validate_failed');
		expect(JSON.stringify(logged)).not.toContain(PRIVATE);
	});
});
