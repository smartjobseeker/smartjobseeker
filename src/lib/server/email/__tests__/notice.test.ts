/**
 * The message to every account: who gets it, what a plain text becomes, and
 * that a second run can tell who already has it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSend = vi.fn();
const mockWhere = vi.fn();

vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: (...a: unknown[]) => mockSend(...a) }));
vi.mock('#lib/server/support/address.ts', () => ({
	supportAddress: () => 'support@sjs.example',
	supportSender: () => 'Smart Job Seeker Support <support@sjs.example>'
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		select: () => ({ from: () => ({ where: (...a: unknown[]) => mockWhere(...a) }) })
	}
}));

import {
	alreadyNotified,
	noticeFingerprint,
	noticeHtml,
	noticeRecipients,
	sendNotice,
	type NoticeAccount
} from '../notice';

const account = (over: Partial<NoticeAccount>): NoticeAccount => ({
	id: 'u1',
	email: 'alex.morgan@acme.io',
	emailVerified: true,
	is_demo: false,
	is_demo_template: false,
	...over
});

beforeEach(() => {
	vi.clearAllMocks();
	mockSend.mockResolvedValue({});
	mockWhere.mockResolvedValue([]);
});

describe('noticeRecipients', () => {
	it('takes every account whose data is held, confirmed address or not', () => {
		const { recipients } = noticeRecipients([
			account({ id: 'a', email: 'a@acme.io' }),
			account({ id: 'b', email: 'b@acme.io', emailVerified: false }),
			account({ id: 'c', email: 'c@acme.io', emailVerified: null })
		]);
		expect(recipients).toEqual([
			{ id: 'a', email: 'a@acme.io', unconfirmed: false },
			{ id: 'b', email: 'b@acme.io', unconfirmed: true },
			{ id: 'c', email: 'c@acme.io', unconfirmed: true }
		]);
	});

	it('leaves out demo copies and addresses no mail can reach, and counts them', () => {
		const result = noticeRecipients([
			account({ id: 'a' }),
			account({ id: 'demo', is_demo: true }),
			account({ id: 'template', is_demo_template: true }),
			account({ id: 'seed', email: 'alex.morgan@example.com' }),
			account({ id: 'local', email: 'someone@nas.local' })
		]);
		expect(result.recipients.map((r) => r.id)).toEqual(['a']);
		expect(result).toMatchObject({ demo: 2, unreachable: 2, notNamed: 0 });
	});

	it('narrows to the addresses named, whatever their case', () => {
		const result = noticeRecipients(
			[account({ id: 'a', email: 'Owner@acme.io' }), account({ id: 'b', email: 'b@acme.io' })],
			[' owner@ACME.io ']
		);
		expect(result.recipients.map((r) => r.id)).toEqual(['a']);
		expect(result.notNamed).toBe(1);
	});

	it('does not send a demo copy the message because it was named', () => {
		const result = noticeRecipients([account({ id: 'demo', is_demo: true })], [account({}).email]);
		expect(result.recipients).toEqual([]);
	});
});

describe('noticeHtml', () => {
	it('makes paragraphs of blank lines and breaks of single ones', () => {
		const html = noticeHtml(' Subject ', 'First line\nsecond line\n\n\nNext paragraph\r\n');
		expect(html).toMatch(/<h2[^>]*>Subject<\/h2>/);
		expect(html).toMatch(/<p[^>]*>First line<br>\nsecond line<\/p>\n<p[^>]*>Next paragraph<\/p>/);
	});

	it('reads nothing in the text as markup, and makes a link of a web address', () => {
		const html = noticeHtml('S', 'Use <b>this</b> & "that": https://sjs.example/a?b=1&c=2');
		expect(html).toContain('Use &lt;b&gt;this&lt;/b&gt; &amp; &quot;that&quot;: <a ');
		expect(html).toMatch(
			/<a href="https:\/\/sjs\.example\/a\?b=1&amp;c=2"[^>]*>https:\/\/sjs\.example\/a\?b=1&amp;c=2<\/a>/
		);
	});
});

describe('noticeFingerprint', () => {
	it('is the same for the same message, however its lines end', () => {
		expect(noticeFingerprint('Subject', 'one\ntwo\n')).toBe(
			noticeFingerprint(' Subject ', 'one\r\ntwo')
		);
	});

	it('changes when the subject or the text does', () => {
		const mark = noticeFingerprint('Subject', 'text');
		expect(noticeFingerprint('Subject!', 'text')).not.toBe(mark);
		expect(noticeFingerprint('Subject', 'text.')).not.toBe(mark);
		expect(mark).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe('alreadyNotified', () => {
	it('returns the addresses this message reached, lowercased', async () => {
		mockWhere.mockResolvedValue([{ to: 'A@acme.io' }, { to: 'b@acme.io' }]);
		const done = await alreadyNotified('abc');
		expect(done.has('a@acme.io')).toBe(true);
		expect(done.size).toBe(2);
	});
});

describe('sendNotice', () => {
	it('sends from support, with the answer going there, and marks the mail', async () => {
		await sendNotice(
			{ id: 'u1', email: 'a@acme.io', unconfirmed: false },
			{ subject: 'Subject', text: 'Hello\r\n\r\nBye\n', fingerprint: 'abc' }
		);
		expect(mockSend).toHaveBeenCalledWith({
			to: 'a@acme.io',
			subject: 'Subject',
			html: noticeHtml('Subject', 'Hello\n\nBye'),
			// The text it was written as, not one read back off the HTML.
			text: 'Hello\n\nBye',
			from: 'Smart Job Seeker Support <support@sjs.example>',
			replyTo: 'support@sjs.example',
			type: 'service_notice',
			userId: 'u1',
			metadata: { notice: 'abc' }
		});
	});
});
