/**
 * The text part of a mail, read off its HTML. A mail sent with an empty one
 * shows blank in a program that reads text only, so what matters is that the
 * words all arrive, in their paragraphs, and that every link's address is
 * there in full: a reset link cut at its `?` is a link that does not work.
 */
import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToText } from './html-to-text.ts';

describe('htmlToText', () => {
	it('keeps paragraphs and headings apart and drops the indentation of the source', () => {
		const html = `
          <h2>Reset your password</h2>
          <p>Click the link below
             to reset your password:</p>
          <p>This link will expire in 1 hour.</p>
        `;
		expect(htmlToText(html)).toBe(
			'Reset your password\n\nClick the link below to reset your password:\n\nThis link will expire in 1 hour.'
		);
	});

	it('writes out each link with its whole address', () => {
		expect(
			htmlToText(
				'<p><a href="https://sjs.example/verify?token=abc&amp;callbackURL=%2F">Verify Email</a></p>'
			)
		).toBe('Verify Email (https://sjs.example/verify?token=abc&callbackURL=%2F)');
	});

	it('does not repeat an address the words already are', () => {
		expect(
			htmlToText(
				'<p>Write to <a href="mailto:help@acme.io?subject=Hi">help@acme.io</a> or see <a href="https://acme.io">https://acme.io</a>.</p>'
			)
		).toBe('Write to help@acme.io or see https://acme.io.');
		expect(htmlToText('<a href="mailto:help@acme.io">the help desk</a>')).toBe(
			'the help desk (help@acme.io)'
		);
		expect(htmlToText('<a href="https://acme.io/x"></a>')).toBe('https://acme.io/x');
		expect(htmlToText('<a href="#top">Back to top</a>')).toBe('Back to top');
		expect(htmlToText('<a href="https://acme.io/jobs">\n  View all matches\n</a>')).toBe(
			'View all matches (https://acme.io/jobs)'
		);
		expect(htmlToText('<a href="#top">Back </a>to top')).toBe('Back to top');
	});

	it('numbers an ordered list and dashes an unordered one', () => {
		const html = `<p>Two things:</p>
          <ol>
            <li><strong>Confirm your email</strong>, from the link.</li>
            <li>Wait for your place.</li>
          </ol>
          <ul><li>one</li><li>two</li></ul>`;
		expect(htmlToText(html)).toBe(
			'Two things:\n\n1. Confirm your email, from the link.\n2. Wait for your place.\n\n- one\n- two'
		);
	});

	it('keeps the line breaks of text shown as written', () => {
		const html =
			'<div style="color:#999">##- reply above this line -##</div>' +
			'<div style="white-space:pre-wrap;margin:16px 0">Hi Alex,\n\nIt is fixed:\n  - step one\n\nRobin</div>' +
			'<p>Ticket #7.</p>';
		expect(htmlToText(html)).toBe(
			'##- reply above this line -##\nHi Alex,\n\nIt is fixed:\n  - step one\n\nRobin\n\nTicket #7.'
		);
		expect(htmlToText('<pre style="font-family:monospace">a  b\nc</pre>')).toBe('a  b\nc');
	});

	it('closes a nested element of the same name without ending the kept text early', () => {
		expect(htmlToText('<div style="white-space:pre-wrap">a\n<div>b</div>c\nd</div>')).toBe(
			'a\nb\nc\nd'
		);
	});

	it('turns line breaks into lines and puts nothing in for a comment, a head or a style', () => {
		const html = `<!DOCTYPE html><html><head><title>Mail</title><style>p { color: red }</style></head>
          <body><!-- Header --><p>Name: Alex<br>Plan: Seeker<br />Sent to: a@acme.io</p></body></html>`;
		expect(htmlToText(html)).toBe('Name: Alex\nPlan: Seeker\nSent to: a@acme.io');
	});

	it('spaces out pills and puts two spaces between table cells', () => {
		const pill = (t: string) => `<span style="display: inline-block; padding: 2px">${t}</span>`;
		expect(htmlToText(`<div>${pill('Remote')}${pill('Full-time')}</div>`)).toBe('Remote Full-time');
		expect(
			htmlToText(
				'<table><tr><td>What</td><td>the Seeker plan</td></tr><tr><td>Amount</td><td>€9</td></tr></table>'
			)
		).toBe('What  the Seeker plan\nAmount  €9');
	});

	it('decodes entities once, so escaped markup reads as the text it was', () => {
		expect(
			htmlToText(
				'<p>Start now &amp; I lose &lt;the&gt; right &#8212; &quot;ok&quot;&nbsp;&#x2713;</p>'
			)
		).toBe('Start now & I lose <the> right — "ok" ✓');
		expect(decodeEntities('&amp;lt; &bogus; &#0;')).toBe('&lt; &bogus; &#0;');
	});

	it('is empty for an empty mail', () => {
		expect(htmlToText('')).toBe('');
		expect(htmlToText('<div>  </div>')).toBe('');
	});
});
