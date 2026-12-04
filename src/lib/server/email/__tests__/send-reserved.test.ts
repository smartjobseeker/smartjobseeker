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
});
