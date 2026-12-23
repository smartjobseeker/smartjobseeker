/** Pages built to be too deep or too long for the packages under cheerio. */

import { describe, expect, it } from 'vitest';
import type { ParentNode } from 'domhandler';
import { htmlToText } from '../ats/html-text';
import { extractLinks } from '../html/extract';
import { loadHtml, MAX_HTML_DEPTH } from '../html/load';
import { stripHtmlForLlm } from '../html/strip';
import { htmlToText as jsonLdText } from '../jobs/json-ld-postings';

function depthOf(root: ParentNode): number {
	let deepest = 0;
	const todo: [ParentNode, number][] = [[root, 0]];
	for (let next = todo.pop(); next; next = todo.pop()) {
		const [node, depth] = next;
		deepest = Math.max(deepest, depth);
		for (const child of node.children) if ('children' in child) todo.push([child, depth + 1]);
	}
	return deepest;
}

describe('loadHtml', () => {
	it('leaves a page of ordinary depth alone', () => {
		const html = '<html><head></head><body><div><p>a <b>b</b> c</p></div></body></html>';
		expect(loadHtml(html).html()).toBe(html);
	});

	it('keeps everything on a page that nests too deep, in order', () => {
		const levels = Array.from({ length: 3000 }, (_, i) => `<div id="d${i}">${i} `).join('');
		const $ = loadHtml(levels);
		expect(depthOf($.root()[0])).toBe(MAX_HTML_DEPTH);
		expect($('div')).toHaveLength(3000);
		expect($('body').text().trim().split(' ').map(Number)).toEqual(
			Array.from({ length: 3000 }, (_, i) => i)
		);
		expect($('#d2998').next().attr('id')).toBe('d2999');
		expect($('#d2999').prev().attr('id')).toBe('d2998');
	});

	it('limits XML too', () => {
		const $ = loadHtml('<a>'.repeat(3000) + 'x', { xml: true });
		expect(depthOf($.root()[0])).toBe(MAX_HTML_DEPTH);
	});
});

describe('what reads a page', () => {
	// The page cleanup threw a RangeError on the first two and took many
	// seconds on the others.
	const pages = {
		'nested lists': '<ul><li>'.repeat(2000) + 'the job',
		'nested blocks': '<div>'.repeat(20_000) + 'the job',
		'a long flat page': '<p>x</p>'.repeat(30_000) + '<p>the job</p>',
		'a long page of empty elements': '<p></p>'.repeat(40_000) + '<p>the job</p>'
	};
	for (const [name, html] of Object.entries(pages)) {
		it(`gets through ${name}`, () => {
			expect(stripHtmlForLlm(html)).toContain('the job');
			expect(htmlToText(html)).toContain('the job');
			expect(jsonLdText(html)).toContain('the job');
			expect(extractLinks(html)).toEqual([]);
		});
	}
});

describe('a posting as text', () => {
	it('puts blocks and list items on lines of their own', () => {
		const html =
			'<h2>Role</h2><p>Build <b>things</b></p><ul><li>React</li><li>Node</li></ul>end<script>no()</script>';
		expect(htmlToText(html)).toBe('Role\n\nBuild things\n\n- React\n- Node\nend');
	});
});
