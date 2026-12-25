import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { handler: string; status: string; body_text: string | null; subject: string | null };
const stored: Row[] = [];

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		insert: () => ({
			values: async (row: Row) => {
				stored.push(row);
			}
		})
	}
}));
vi.mock('#lib/server/db/schema.ts', () => ({ inbound_emails: {} }));
vi.mock('../verification-relay', () => ({
	extractTokenFromRecipient: () => null,
	processInboundEmail: vi.fn()
}));

const receiveSupportMail = vi.fn();
vi.mock('#lib/server/support/tickets.ts', () => ({
	receiveSupportMail: (...args: unknown[]) => receiveSupportMail(...args)
}));

const sendOpsNotice = vi.fn();
vi.mock('#lib/server/ops/notify.ts', () => ({
	sendOpsNotice: (...args: unknown[]) => sendOpsNotice(...args)
}));

import { getEnv } from '#lib/tools/get-env.ts';
import { routeInboundEmail } from '../inbound-router';

const mail = {
	recipient: 'support@example.com',
	fromAddress: 'Alex Morgan <alex.morgan@example.org>',
	subject: 'A question',
	bodyText: 'Hello',
	bodyHtml: null
};
const verified = { verified: true };

describe('support@ route', () => {
	beforeEach(() => {
		stored.length = 0;
		receiveSupportMail.mockReset().mockResolvedValue({ outcome: 'created', ticketId: 4 });
		sendOpsNotice.mockReset().mockResolvedValue(undefined);
		vi.mocked(getEnv).mockImplementation(((key: string, fallback = '') =>
			key === 'SJS_EMAIL_FROM' ? 'noreply@example.com' : fallback) as typeof getEnv);
	});

	it('files a verified message as a ticket, and logs it without the text', async () => {
		const result = await routeInboundEmail(mail, verified);

		expect(result).toMatchObject({
			success: true,
			handler: 'support',
			message: 'Opened ticket #4'
		});
		expect(receiveSupportMail).toHaveBeenCalledOnce();
		expect(stored).toMatchObject([{ handler: 'support', status: 'ticket', body_text: null }]);
	});

	it("routes a ticket's own address too", async () => {
		receiveSupportMail.mockResolvedValue({ outcome: 'added', ticketId: 4 });
		const result = await routeInboundEmail(
			{ ...mail, recipient: 'support+0123456789abcdef0123456789abcdef@example.com' },
			verified
		);
		expect(result.message).toBe('Added to ticket #4');
	});

	it('only stores a message whose request was not verified', async () => {
		const result = await routeInboundEmail(mail);

		expect(result.success).toBe(true);
		expect(receiveSupportMail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ status: 'received', body_text: 'Hello' }]);
	});

	it('only stores a copy another instance passed on', async () => {
		await routeInboundEmail(mail, { broadcast: true, verified: true });

		expect(receiveSupportMail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ status: 'received' }]);
	});

	it('keeps a message it did not file, with its text, under the reason', async () => {
		receiveSupportMail.mockResolvedValue({ outcome: 'ignored', reason: 'automated' });
		const result = await routeInboundEmail(mail, verified);

		expect(result.message).toBe('Not filed (automated)');
		expect(stored).toMatchObject([{ status: 'automated', body_text: 'Hello' }]);
	});

	it('keeps the message and alerts the operator when filing fails', async () => {
		receiveSupportMail.mockRejectedValue(new Error('connection refused'));
		const result = await routeInboundEmail(mail, verified);

		// Accepted, so the provider does not deliver it a second time.
		expect(result.success).toBe(true);
		expect(stored).toMatchObject([{ status: 'failed', body_text: 'Hello' }]);
		expect(sendOpsNotice).toHaveBeenCalledOnce();
		expect(sendOpsNotice.mock.calls[0][0].body).toContain('connection refused');
		expect(sendOpsNotice.mock.calls[0][0].link.url).toMatch(/\/admin\/inbox$/);
	});

	it('leaves other addresses alone', async () => {
		const result = await routeInboundEmail(
			{ ...mail, recipient: 'supportive@example.com' },
			verified
		);

		expect(result.handler).toBe('unhandled');
		expect(receiveSupportMail).not.toHaveBeenCalled();
	});
});
