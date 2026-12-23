/** Posting HTML that a board's JSON can carry and a browser never would. */

import { describe, expect, it } from 'vitest';
import { htmlToText } from '../html-text';
import { stripHtmlForLlm } from '../../html/strip';

describe('half an emoji in posting HTML', () => {
	// JSON can spell out a lone surrogate. parse5 before 8.1.1 threw a
	// RangeError at two low ones in a row, which failed the whole board's sweep
	// (GHSA-wp8c-jm64-5g84).
	const html: string = JSON.parse('"<p>Remote \\udc00\\udc00 role</p>"');

	it('is read as text around it', () => {
		expect(htmlToText(html)).toMatch(/^Remote .* role$/);
		expect(stripHtmlForLlm(html)).toContain('role');
	});
});
