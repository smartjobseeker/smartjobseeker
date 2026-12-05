import { describe, expect, it } from 'vitest';
import { externalHref } from './external-href';

describe('externalHref', () => {
	it('keeps web, mail and phone links', () => {
		for (const href of [
			'https://example.com/a?b=1#c',
			'http://example.com',
			'mailto:alex.morgan@example.com',
			'tel:+15550100'
		]) {
			expect(externalHref(href)).toBe(href);
		}
	});

	it('keeps a link with no scheme, which the browser reads as a path', () => {
		expect(externalHref('example.com/me')).toBe('example.com/me');
		expect(externalHref('  https://example.com  ')).toBe('https://example.com');
	});

	it('is nothing for a scheme that runs or embeds', () => {
		for (const href of [
			'javascript:alert(1)',
			'JavaScript:alert(1)',
			' javascript:alert(1)',
			'java\tscript:alert(1)',
			'java\nscript:alert(1)',
			'data:text/html,<script>alert(1)</script>',
			'vbscript:msgbox(1)',
			'file:///etc/passwd',
			'blob:https://example.com/x'
		]) {
			expect(externalHref(href)).toBeUndefined();
		}
	});

	it('is nothing for an empty or missing value', () => {
		for (const href of [null, undefined, '', '   ', 42, {}]) {
			expect(externalHref(href)).toBeUndefined();
		}
	});
});
