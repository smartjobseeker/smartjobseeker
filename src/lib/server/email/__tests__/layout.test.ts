/**
 * The layout every mail shares. What it is for is pinned here: a web address
 * in a mail is a link whatever program reads it, text from outside stays text,
 * and nothing in a mail needs a server to be shown.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback = '') =>
		key === 'SJS_APP_URL_HOST' ? 'https://jobs.example.com/' : fallback
}));

import { appLink, button, card, details, linkify, mailHtml, panel } from '../layout';
import { htmlToText } from '#lib/utils/html-to-text.ts';

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe('linkify', () => {
	it('makes a link of a web address, and escapes the rest', () => {
		const html = linkify('Open <it> at https://sjs.example/admin/feedback?ticket=114&x=1 & reply');
		expect(html).toMatch(
			/^Open &lt;it&gt; at <a href="https:\/\/sjs\.example\/admin\/feedback\?ticket=114&amp;x=1"[^>]*>https:\/\/sjs\.example\/admin\/feedback\?ticket=114&amp;x=1<\/a> &amp; reply$/
		);
	});

	it.each([
		['See https://sjs.example/a.', 'https://sjs.example/a'],
		['(see https://sjs.example/a)', 'https://sjs.example/a'],
		['(https://sjs.example/a).', 'https://sjs.example/a'],
		['https://sjs.example/wiki/Job_(role)', 'https://sjs.example/wiki/Job_(role)'],
		['Is it https://sjs.example/?', 'https://sjs.example/']
	])('leaves the punctuation around an address out of it: %s', (text, url) => {
		expect(hrefs(linkify(text))).toEqual([url]);
		// Nothing is lost on the way.
		expect(htmlToText(linkify(text))).toBe(text);
	});

	it('links every address, and nothing that is not one', () => {
		expect(hrefs(linkify('http://a.example/1\nhttps://b.example/2'))).toHaveLength(2);
		expect(linkify('javascript:alert(1) https:// ftp://x.example')).not.toContain('<a');
	});

	it('cannot be broken out of with a quote', () => {
		expect(linkify('https://a.example/"onclick="x')).toMatch(
			/^<a href="https:\/\/a\.example\/" style="[^"]*">https:\/\/a\.example\/<\/a>&quot;onclick=&quot;x$/
		);
	});

	it('reads a long run of brackets quickly', () => {
		const started = performance.now();
		linkify(`https://a.example/${')'.repeat(200_000)}`);
		linkify('https://'.repeat(50_000));
		expect(performance.now() - started).toBeLessThan(2000);
	});
});

describe('mailHtml', () => {
	const html = mailHtml({
		title: 'Title <b>',
		body: `<p>Text with <a href="https://sjs.example/x">a link</a></p><ul><li>one</li></ul>
			${details([['Name', 'Alex <Morgan>']])}${panel('A panel', '<p>In it</p>')}
			${button('https://sjs.example/go?a=1&b=2', 'Go')}`,
		footer: '<p>Below</p>'
	});

	it('styles every bare tag, so no program shows its own sizes', () => {
		expect(html).not.toMatch(/<(p|ul|ol|li|blockquote)>/);
		expect(html).toMatch(/<a style="[^"]*" href="https:\/\/sjs\.example\/x">/);
	});

	it('escapes what it is given as text', () => {
		expect(html).toContain('Title &lt;b&gt;');
		expect(html).toContain('Alex &lt;Morgan&gt;');
		expect(html).toContain('href="https://sjs.example/go?a=1&amp;b=2"');
	});

	it('needs nothing from a server: no pictures, no stylesheet, no script', () => {
		expect(html).not.toMatch(/<img|<link|<style|<script|@import|url\(/);
	});

	it('reads well as plain text, the address of a button written out', () => {
		expect(htmlToText(html)).toBe(
			'Smart Job Seeker\n\nTitle <b>\n\nText with a link (https://sjs.example/x)\n\n- one\n\nName  Alex <Morgan>\n\nA panel\n\nIn it\n\nGo (https://sjs.example/go?a=1&b=2)\n\nBelow'
		);
	});

	it('carries no link of its own: a security notice has none to click', () => {
		expect(mailHtml({ title: 'Notice', body: '<p>Text</p>' })).not.toContain('href=');
	});

	it('leaves text that looks like a tag alone', () => {
		expect(card('&lt;p&gt;')).toContain('&lt;p&gt;');
	});
});

describe('appLink', () => {
	it('puts a path on the address of the instance, with one slash', () => {
		expect(appLink('/admin/inbox')).toBe('https://jobs.example.com/admin/inbox');
	});
});
