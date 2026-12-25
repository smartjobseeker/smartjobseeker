/**
 * The parts of the ticket flow that decide before the database is asked, and
 * the mail an answer goes out as. The flow against a real database is checked
 * by hand (planning: SUPPORT-INBOX.md, "How it was verified").
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbCalls: string[] = [];
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: new Proxy(
		{},
		{
			get: (_t, name: string) => {
				dbCalls.push(name);
				throw new Error(`database touched: ${name}`);
			}
		}
	)
}));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('../notify', () => ({ notifySupportTeam: vi.fn() }));

import { getEnv } from '#lib/tools/get-env.ts';
import { answerSubject, composeAnswer, receiveSupportMail } from '../tickets';
import { REPLY_MARKER } from '../text';

beforeEach(() => {
	dbCalls.length = 0;
	vi.mocked(getEnv).mockImplementation(((key: string, fallback = '') =>
		key === 'SJS_EMAIL_FROM' ? 'noreply@example.com' : fallback) as typeof getEnv);
});

const mail = {
	recipient: 'support@example.com',
	fromAddress: 'Alex Morgan <alex.morgan@example.org>',
	subject: 'A question',
	bodyText: 'Hello',
	bodyHtml: null
};

describe('receiveSupportMail, before the database', () => {
	it('ignores mail to another address', async () => {
		expect(await receiveSupportMail({ ...mail, recipient: 'noreply@example.com' })).toEqual({
			outcome: 'ignored',
			reason: 'not_support'
		});
	});

	it('ignores a sender with no address', async () => {
		expect(await receiveSupportMail({ ...mail, fromAddress: 'Mail Delivery Subsystem' })).toEqual({
			outcome: 'ignored',
			reason: 'no_sender'
		});
	});

	it('ignores mail from our own addresses, so nothing answers itself', async () => {
		for (const fromAddress of ['support@example.com', 'Support <noreply@example.com>']) {
			expect(await receiveSupportMail({ ...mail, fromAddress })).toEqual({
				outcome: 'ignored',
				reason: 'own_address'
			});
		}
	});

	it('ignores an out-of-office note', async () => {
		expect(
			await receiveSupportMail({ ...mail, subject: 'Automatic reply: Re: A question [#3]' })
		).toEqual({ outcome: 'ignored', reason: 'automated' });
		expect(dbCalls).toEqual([]);
	});
});

describe('answerSubject', () => {
	it('tags the ticket once, whatever the earlier rounds left', () => {
		expect(answerSubject(12, 'A question')).toBe('Re: A question [#12]');
		expect(answerSubject(12, 'RE: Re: A question [#12]')).toBe('Re: A question [#12]');
		expect(answerSubject(12, 'Fwd: AW: A question')).toBe('Re: A question [#12]');
	});

	it('has something to say when there was no subject', () => {
		expect(answerSubject(5, null)).toBe('Re: Your message [#5]');
	});
});

describe('composeAnswer', () => {
	const answer = (message: string, quoted: string | null = 'Hello') =>
		composeAnswer({ ticketId: 7, subject: 'A question', message, quoted });

	it('puts the marker first, so a reply is cut above our text', () => {
		const { html } = answer('Try again now.');
		expect(html.indexOf(REPLY_MARKER)).toBeLessThan(html.indexOf('Try again now.'));
	});

	it('escapes both the answer and the quote', () => {
		const { html } = answer('<b>hi</b>', '<img src=x onerror=alert(1)>');
		expect(html).toContain('&lt;b&gt;hi&lt;/b&gt;');
		expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
		expect(html).not.toContain('<img');
	});

	it("makes links of the answer's addresses, and not of the writer's", () => {
		const { html } = answer('See https://sjs.example/guide.', 'I went to https://other.example/x');
		expect(html).toContain('<a href="https://sjs.example/guide"');
		expect(html).not.toContain('href="https://other.example');
		expect(html).toContain('https://other.example/x');
	});

	it('quotes what the writer said last, cut short', () => {
		const { html } = answer('ok', 'q'.repeat(5000));
		expect(html).toContain('<blockquote');
		expect(html.match(/q{100,}/)![0].length).toBe(2000);
	});

	it('leaves the quote out when there is none', () => {
		expect(answer('ok', null).html).not.toContain('<blockquote');
	});
});
