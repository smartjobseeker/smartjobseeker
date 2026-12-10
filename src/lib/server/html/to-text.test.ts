import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities, htmlToPlainText } from './to-text';

const options = {
	lineEndingTags: new Set(['p', 'div', 'li']) as ReadonlySet<string>,
	tagReplacement: ' ' as const
};

const text = (html: string) => htmlToPlainText(html, options);

describe('htmlToPlainText', () => {
	it('drops tags and keeps the words apart', () => {
		expect(text('<b>bold</b><i>italic</i>')).toBe(' bold  italic ');
	});

	it('joins the words when a tag leaves nothing behind', () => {
		expect(htmlToPlainText('re<b>mark</b>able', { ...options, tagReplacement: '' })).toBe(
			'remarkable'
		);
	});

	it('ends a line at a closing block tag and at a break', () => {
		expect(text('<p>one</p><p>two</p>three<br>four<br/>five')).toBe(
			' one\n two\nthree\nfour\nfive'
		);
	});

	it('removes a script or a style with what it holds, whatever its case', () => {
		expect(text('a<script type="x">var b = "<p>";</script>c')).toBe('ac');
		expect(text('a<STYLE>p { color: red }</Style >c')).toBe('ac');
	});

	it('keeps the text after a script that is never closed', () => {
		expect(text('a<script>b<p>c</p>')).toBe('a b c\n');
	});

	it('removes a comment, also one that holds a tag', () => {
		expect(text('a<!-- <p>hidden</p> > -->b')).toBe('ab');
	});

	it('treats a comment that is never closed as a tag', () => {
		expect(text('a<!-- open >b')).toBe('a b');
	});

	it('leaves a bracket that opens no tag as text', () => {
		expect(text('1 < 2 and no more')).toBe('1 < 2 and no more');
		expect(text('a <> b')).toBe('a <> b');
	});

	it('does not read an element named like a script as one', () => {
		expect(text('<scripted>kept</scripted>')).toBe(' kept ');
	});

	it('decodes each reference once', () => {
		expect(text('a&nbsp;b &amp;lt; &lt;p&gt; &quot;q&quot; &#39;s&#39; &#x41;&#66;')).toBe(
			'a b &lt; <p> "q" \'s\' AB'
		);
	});
});

describe('decodeHtmlEntities', () => {
	it('drops a reference to NUL, to a surrogate or past the last character', () => {
		expect(decodeHtmlEntities('a&#0;b&#xD800;c&#9999999;d')).toBe('abcd');
	});

	it('leaves a name it does not know', () => {
		expect(decodeHtmlEntities('&copy; &unknown;')).toBe('&copy; &unknown;');
	});
});

/**
 * Each of these took time that grew with the square of its length under the
 * patterns this replaced: 43 seconds for 200 KB of "<". The sizes here are ten
 * times that, and the limit is loose enough for a busy machine while still far
 * below what a quadratic reading would need (over an hour).
 */
describe('time on input made to be slow', () => {
	const MB2 = 2 * 1024 * 1024;
	const cases: [string, string][] = [
		['opening brackets', '<'.repeat(MB2)],
		['scripts that never close', '<script>'.repeat(MB2 / 8)],
		['styles that never close', '<style>'.repeat(MB2 / 7)],
		['closing halves with no bracket', '<script>' + '</script'.repeat(MB2 / 8)],
		['comments that never close', '<!--'.repeat(MB2 / 4)],
		['ampersands', '&'.repeat(MB2)],
		['references cut short', '&#1234567'.repeat(MB2 / 9)]
	];

	it.each(cases)('reads 2 MB of %s in linear time', (_name, html) => {
		const started = performance.now();
		text(html);
		expect(performance.now() - started).toBeLessThan(5000);
	});
});
