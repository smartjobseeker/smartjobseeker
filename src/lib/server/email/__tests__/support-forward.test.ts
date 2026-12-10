import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored: { handler: string; status: string; recipient: string }[] = [];

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		insert: () => ({
			values: async (row: { handler: string; status: string; recipient: string }) => {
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

const sendEmail = vi.fn();
vi.mock('../index', () => ({ sendEmail: (...args: unknown[]) => sendEmail(...args) }));

const sendOpsNotice = vi.fn();
vi.mock('#lib/server/ops/notify.ts', () => ({
	sendOpsNotice: (...args: unknown[]) => sendOpsNotice(...args)
}));

import { getEnv } from '#lib/tools/get-env.ts';
import { routeInboundEmail } from '../inbound-router';
import { buildSupportForward, htmlToText, replyAddress } from '../support-forward';

const mail = {
	recipient: 'support@example.com',
	fromAddress: 'Alex Morgan <alex.morgan@example.com>',
	subject: 'I cancel my purchase',
	bodyText: 'To Smart Job Seeker: I cancel my purchase of the plan.\nAlex',
	bodyHtml: null
};

describe('support@ route', () => {
	// getEnv is mocked for every test (vitest.setup.ts); this file decides
	// what the one variable under test holds.
	let forwardTo = '';

	beforeEach(() => {
		stored.length = 0;
		sendEmail.mockReset().mockResolvedValue({});
		sendOpsNotice.mockReset().mockResolvedValue(undefined);
		forwardTo = 'owner@example.org';
		vi.mocked(getEnv).mockImplementation(((key: string, fallback = '') =>
			key === 'SJS_SUPPORT_FORWARD_TO' ? forwardTo : fallback) as typeof getEnv);
	});

	const verified = { verified: true };

	it('forwards to the operator with the writer as Reply-To', async () => {
		const result = await routeInboundEmail(mail, verified);

		expect(result).toMatchObject({ success: true, handler: 'support' });
		expect(sendEmail).toHaveBeenCalledOnce();
		expect(sendEmail.mock.calls[0][0]).toMatchObject({
			to: 'owner@example.org',
			subject: '[Support] I cancel my purchase',
			replyTo: 'alex.morgan@example.com',
			type: 'support_forward'
		});
		expect(stored).toMatchObject([{ handler: 'support', status: 'forwarded' }]);
	});

	it('matches the address whatever its case', async () => {
		await routeInboundEmail({ ...mail, recipient: 'Support@Example.com' }, verified);
		expect(sendEmail).toHaveBeenCalledOnce();
	});

	it('only stores a message whose request was not verified', async () => {
		const result = await routeInboundEmail(mail);

		expect(result.success).toBe(true);
		expect(sendEmail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ handler: 'support', status: 'received' }]);
	});

	it('only stores a copy another instance passed on', async () => {
		await routeInboundEmail(mail, { broadcast: true, verified: true });

		expect(sendEmail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ handler: 'support', status: 'received' }]);
	});

	it('only stores when no mailbox is configured', async () => {
		forwardTo = '';
		const result = await routeInboundEmail(mail, verified);

		expect(result.success).toBe(true);
		expect(sendEmail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ handler: 'support', status: 'received' }]);
	});

	it('does not forward to the support address itself', async () => {
		forwardTo = 'SUPPORT@example.com';
		await routeInboundEmail(mail, verified);

		expect(sendEmail).not.toHaveBeenCalled();
		expect(stored).toMatchObject([{ status: 'received' }]);
	});

	it('keeps the message and alerts the operator when sending fails', async () => {
		sendEmail.mockRejectedValue(new Error('SMTP2GO API error (500)'));
		const result = await routeInboundEmail(mail, verified);

		// Accepted, so the provider does not deliver it a second time.
		expect(result.success).toBe(true);
		expect(stored).toMatchObject([{ handler: 'support', status: 'failed' }]);
		expect(sendOpsNotice).toHaveBeenCalledOnce();
		expect(sendOpsNotice.mock.calls[0][0].body).toContain('SMTP2GO API error (500)');
	});

	it('leaves other addresses alone', async () => {
		const result = await routeInboundEmail(
			{ ...mail, recipient: 'supportive@example.com' },
			verified
		);

		expect(result.handler).toBe('unhandled');
		expect(sendEmail).not.toHaveBeenCalled();
	});
});

describe('buildSupportForward', () => {
	it('escapes the body, so the writer cannot put markup in the forward', () => {
		const { html } = buildSupportForward({ ...mail, bodyText: '<img src=x onerror=alert(1)>' });
		expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
		expect(html).not.toContain('<img');
	});

	it('reads an HTML-only message as text', () => {
		const { html } = buildSupportForward({
			...mail,
			bodyText: null,
			bodyHtml: '<p>Hello,</p><p>I have a question.</p>'
		});
		expect(html).toContain('Hello,\nI have a question.');
	});

	it('keeps a subject on one line', () => {
		const { subject } = buildSupportForward({ ...mail, subject: 'Hi\r\nBcc: someone' });
		expect(subject).toBe('[Support] Hi Bcc: someone');
	});

	it('says so when there is no subject or text', () => {
		const forward = buildSupportForward({ ...mail, subject: null, bodyText: null });
		expect(forward.subject).toBe('[Support] (no subject)');
		expect(forward.html).toContain('(no text)');
	});
});

describe('replyAddress', () => {
	it('takes the address out of a display name', () => {
		expect(replyAddress('Alex Morgan <alex.morgan@example.com>')).toBe('alex.morgan@example.com');
	});

	it('takes a bare address as it is', () => {
		expect(replyAddress('alex@example.com')).toBe('alex@example.com');
	});

	it('gives nothing for a sender without an address', () => {
		expect(replyAddress('Mail Delivery Subsystem')).toBeNull();
	});
});

describe('htmlToText', () => {
	it('drops styles and scripts and keeps line breaks', () => {
		expect(
			htmlToText('<style>p{color:red}</style><div>One<br>Two</div><script>x()</script>&amp; three')
		).toBe('One\nTwo\n& three');
	});
});

/**
 * Anyone can write to the support address, and both of these took time that
 * grew with the square of the length: ten seconds for 100 KB of "<" in a body,
 * nine for 80 KB of one letter in a sender header.
 */
describe('input made to be slow', () => {
	const MB2 = 2 * 1024 * 1024;

	it.each([
		['opening brackets', '<'.repeat(MB2)],
		['scripts that never close', '<script>'.repeat(MB2 / 8)]
	])('reads a 2 MB body of %s quickly', (_name, body) => {
		const started = performance.now();
		htmlToText(body);
		expect(performance.now() - started).toBeLessThan(5000);
	});

	it('reads a 2 MB sender header quickly, and still finds an address at its start', () => {
		const started = performance.now();
		expect(replyAddress('a'.repeat(MB2))).toBeNull();
		expect(replyAddress(`Alex Morgan <alex.morgan@example.com>${' '.repeat(MB2)}`)).toBe(
			'alex.morgan@example.com'
		);
		expect(performance.now() - started).toBeLessThan(5000);
	});
});
