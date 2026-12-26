import { describe, expect, it } from 'vitest';
import { copyText } from '#lib/texts/copy-text.ts';

describe('copyText', () => {
	it('leaves the markdown signs out', () => {
		expect(copyText('## Why me\n\nI **led** a _small_ team, see `deploy.sh`.')).toBe(
			'Why me\n\nI led a small team, see deploy.sh.'
		);
	});

	it('keeps paragraphs, line breaks and lists', () => {
		expect(copyText('Dear team,\n\nTwo things:\n\n- React\n- Node.js\n\nRegards,\nAlex')).toBe(
			'Dear team,\n\nTwo things:\n\n- React\n- Node.js\n\nRegards,\nAlex'
		);
		expect(copyText('1. First\n2. Second')).toBe('1. First\n2. Second');
	});

	it('writes out where a link goes', () => {
		expect(copyText('See [my site](https://example.com/work).')).toBe(
			'See my site (https://example.com/work).'
		);
	});

	it('keeps the characters HTML and markdown have a use for', () => {
		expect(copyText('R&D, a < b, "5 * 3", snake_case and C\\# at €80')).toBe(
			'R&D, a < b, "5 * 3", snake_case and C# at €80'
		);
	});
});
