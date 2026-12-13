import { describe, expect, it } from 'vitest';
import { bodyOf, htmlToText, isAutomated, REPLY_MARKER, stripQuotedReply } from '../text';

describe('stripQuotedReply', () => {
	it('cuts at our own marker', () => {
		const text = `Thanks, that worked.\n\n> ${REPLY_MARKER}\n> Try signing in again.`;
		expect(stripQuotedReply(text)).toBe('Thanks, that worked.');
	});

	it('cuts at an "On … wrote:" line', () => {
		const text =
			'Still broken for me.\n\nOn Mon, 7 Dec 2026 at 10:00, Support <support@example.com> wrote:\n> Try again.';
		expect(stripQuotedReply(text)).toBe('Still broken for me.');
	});

	it('cuts a wrapped attribution at its first line', () => {
		const text =
			'Still broken.\n\nOn Mon, 7 Dec 2026 at 10:00, Smart Job Seeker Support <\nsupport@example.com> wrote:\n> Try again.';
		expect(stripQuotedReply(text)).toBe('Still broken.');
	});

	it('reads attributions in other languages', () => {
		expect(stripQuotedReply('Dank je.\n\nOp 7 dec. 2026 schreef Support:\n> Hoi')).toBe('Dank je.');
		expect(stripQuotedReply('Danke.\n\nAm 7. Dez. 2026 schrieb Support:\n> Hallo')).toBe('Danke.');
	});

	it("cuts Outlook's quoted header block", () => {
		const text = 'See below.\n\nFrom: Support <support@example.com>\nSent: Monday\nSubject: Re: hi';
		expect(stripQuotedReply(text)).toBe('See below.');
	});

	it('drops a trailing quote with no attribution', () => {
		expect(stripQuotedReply('Yes please.\n\n> Do you want a refund?\n> Thanks')).toBe(
			'Yes please.'
		);
	});

	it('keeps quotes in the middle of a message', () => {
		const text = 'You wrote:\n> Try again\nI did, twice.';
		expect(stripQuotedReply(text)).toContain('I did, twice.');
	});

	it('keeps the whole text when cutting would leave nothing', () => {
		const text = '> only a quote';
		expect(stripQuotedReply(text)).toBe('> only a quote');
	});
});

describe('isAutomated', () => {
	const base = { fromAddress: 'alex.morgan@example.com', subject: 'Question' };

	it('lets a person through', () => {
		expect(isAutomated(base)).toBe(false);
	});

	it.each([
		['Automatic reply: Re: your ticket [#4]'],
		['Out of Office: back Monday'],
		['Re: Out of office'],
		['Undeliverable: Re: your question'],
		['Delivery Status Notification (Failure)'],
		['Automatisch antwoord: vakantie']
	])('knows the subject "%s"', (subject) => {
		expect(isAutomated({ ...base, subject })).toBe(true);
	});

	it.each(['mailer-daemon@example.com', 'postmaster@example.com', 'noreply@example.com'])(
		'knows the sender %s',
		(fromAddress) => {
			expect(isAutomated({ ...base, fromAddress })).toBe(true);
		}
	);

	it('reads the headers when there are any', () => {
		expect(isAutomated({ ...base, headers: { 'auto-submitted': 'auto-replied' } })).toBe(true);
		expect(isAutomated({ ...base, headers: { 'auto-submitted': 'no' } })).toBe(false);
		expect(isAutomated({ ...base, headers: { precedence: 'bulk' } })).toBe(true);
		expect(isAutomated({ ...base, headers: { 'list-id': '<news.example.com>' } })).toBe(true);
	});

	it('does not take a subject that only mentions an auto-reply', () => {
		expect(isAutomated({ ...base, subject: 'Your automatic reply feature is broken' })).toBe(false);
	});
});

describe('bodyOf', () => {
	it('prefers the text part', () => {
		expect(bodyOf({ bodyText: ' Hello \r\n', bodyHtml: '<p>Other</p>' })).toBe('Hello');
	});

	it('reads an HTML-only message as text', () => {
		expect(bodyOf({ bodyText: null, bodyHtml: '<p>Hello,</p><p>I have a question.</p>' })).toBe(
			'Hello,\nI have a question.'
		);
	});

	it('caps a huge body', () => {
		expect(bodyOf({ bodyText: 'a'.repeat(200_000), bodyHtml: null }).length).toBe(50_000);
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
 * Anyone can write to the support address. The pattern chains that read
 * these bodies before took ten seconds over 100 KB of "<".
 */
describe('input made to be slow', () => {
	const MB2 = 2 * 1024 * 1024;

	it.each([
		['opening brackets', '<'.repeat(MB2)],
		['scripts that never close', '<script>'.repeat(MB2 / 8)]
	])('reads a 2 MB HTML body of %s quickly', (_name, html) => {
		const started = performance.now();
		bodyOf({ bodyText: null, bodyHtml: html });
		expect(performance.now() - started).toBeLessThan(5000);
	});

	it('strips a long reply of one line quickly', () => {
		const started = performance.now();
		stripQuotedReply('On '.repeat(20_000) + 'x'.repeat(50_000));
		stripQuotedReply('> \n'.repeat(20_000));
		expect(performance.now() - started).toBeLessThan(5000);
	});

	it('checks a long subject quickly', () => {
		const started = performance.now();
		isAutomated({ fromAddress: 'a'.repeat(MB2), subject: 're: '.repeat(MB2 / 4) });
		expect(performance.now() - started).toBeLessThan(5000);
	});
});
