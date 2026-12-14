/**
 * Mail to a reserved address is logged and not sent.
 *
 * The seeds and the demo copies sign up through the app's own path, so their
 * verification mail arrives here like anyone's. Nothing may leave for an
 * address that can only bounce, and the row still has to be written: the mail
 * log is where a test account's link is read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		insert: () => ({
			values: async (row: Record<string, unknown>) => {
				logged.push(row);
			}
		})
	}
}));
vi.mock('#lib/server/db/schema.ts', () => ({ sent_emails: {} }));
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback: string) => (key === 'SJS_SMTP2GO_API_KEY' ? 'key' : fallback)
}));

import { sendEmail } from '../index';

const fetchMock = vi.fn(async () => ({
	ok: true,
	json: async () => ({ data: { succeeded: 1, failed: 0, email_id: 'abc' } })
}));

beforeEach(() => {
	logged.length = 0;
	fetchMock.mockClear();
	vi.stubGlobal('fetch', fetchMock);
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('sendEmail', () => {
	it('logs a mail to a reserved address without sending it', async () => {
		const result = await sendEmail({
			to: 'alex.morgan@example.com',
			subject: 'Verify your email',
			html: '<p>link</p>',
			type: 'verification'
		});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result).toEqual({ skipped: true });
		expect(logged).toEqual([
			expect.objectContaining({ to: 'alex.morgan@example.com', status: 'skipped' })
		]);
	});

	it('sends a mail to any other address', async () => {
		await sendEmail({ to: 'alex@acme.io', subject: 'Verify your email', html: '<p>link</p>' });

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(logged).toEqual([expect.objectContaining({ to: 'alex@acme.io', status: 'sent' })]);
	});

	it('sends a text part with the HTML, read off it unless one is given', async () => {
		const body = (call: number) =>
			JSON.parse((fetchMock.mock.calls[call] as unknown as [string, { body: string }])[1].body);

		await sendEmail({
			to: 'alex@acme.io',
			subject: 'Reset your password',
			html: '<p>Follow <a href="https://sjs.example/reset/t0k?cb=%2F&amp;x=1">this link</a>.</p>'
		});
		await sendEmail({
			to: 'alex@acme.io',
			subject: 'Notice',
			html: '<p>Hello</p>',
			text: 'Hello, as written'
		});

		expect(body(0)).toMatchObject({
			html_body: expect.stringContaining('<a href='),
			text_body: 'Follow this link (https://sjs.example/reset/t0k?cb=%2F&x=1).'
		});
		expect(body(1).text_body).toBe('Hello, as written');
	});
});
