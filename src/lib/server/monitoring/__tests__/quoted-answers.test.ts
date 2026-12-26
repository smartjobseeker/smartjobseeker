/**
 * What an error says about the model's answer, once it leaves the process.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('SENTRY_DSN', 'http://key@127.0.0.1:9/1'));

import { parseToolCall } from '@langchain/core/output_parsers/openai_tools';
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

/** The message of whatever this throws. */
function messageOf(work: () => unknown): string {
	try {
		work();
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error('nothing was thrown');
}

// Thrown by the code that throws them, so a new wording fails here.
const unread = messageOf(() => JSON.parse(PRIVATE));
const unreadInside = messageOf(() => JSON.parse(`{"note": ${PRIVATE}, and more after it}`));
const unreadCall = messageOf(() =>
	parseToolCall({
		id: '1',
		type: 'function',
		function: { name: 'edit_story', arguments: `{"text": "${PRIVATE}` }
	})
);

describe('withoutQuotedAnswer', () => {
	it.each([
		['a refusal', refused, 'json_validate_failed'],
		['one inside another message', JSON.stringify({ said: refused }), 'json_validate_failed'],
		['a parser', `Failed to parse. Text: "${PRIVATE}". Error: x`, 'Failed to parse'],
		['a list parser', `Could not parse output: ${PRIVATE}`, 'Could not parse output'],
		['JSON.parse', unread, 'Unexpected token'],
		['JSON.parse further in', unreadInside, 'Unexpected token'],
		['a tool call', unreadCall, 'edit_story'],
		[
			'our own parse error',
			`Failed to parse JSON response from groq: ${unread}\nResponse was: ${PRIVATE}`,
			'response from groq'
		],
		[
			'our own schema error, with what was wrong',
			`Failed to parse JSON response from groq: [{"expected":"int"}]\nResponse was: ${PRIVATE}`,
			'"expected":"int"'
		],
		[
			'a truncated answer',
			`groq JSON response appears truncated. Response length: 900 chars. Last 200 chars: ...${PRIVATE}`,
			'900 chars'
		],
		['an envelope', `unrecognised skills envelope: {"a":"${PRIVATE}"}`, 'skills envelope']
	])('cuts %s where the quote starts', (_what, message, kept) => {
		expect(withoutQuotedAnswer(message)).toContain(kept);
		expect(withoutQuotedAnswer(message)).not.toContain('Alex');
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

	it('is not in the cause of an error either', async () => {
		const cause = new SyntaxError(unread);
		Sentry.captureException(new Error('The answer could not be read', { cause }));

		await vi.waitFor(() => expect(events).toHaveLength(1));
		// The messages alone: a frame carries the source around it, which is this file.
		const [event] = events.splice(0) as { exception: { values: { value: string }[] } }[];
		const said = event.exception.values.map((exception) => exception.value);
		expect(said).toHaveLength(2);
		expect(said.join()).toContain('Unexpected token');
		expect(said.join()).not.toContain('Alex');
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
