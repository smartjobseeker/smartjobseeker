import { describe, expect, it } from 'vitest';
import { searchWords } from '../search-words.js';

const DEVELOPER = 'developer or engineer or programmer or developers or engineers or programmers';

describe('searchWords', () => {
	it.each(['frontend developer', 'Front-end Developer', 'front end developer'])(
		'takes the other ways to write "%s"',
		(terms) => {
			const words = ['frontend or "front end"', DEVELOPER];
			expect(searchWords(terms)).toEqual({ words, varied: words });
		}
	);

	it('keeps a word that is written one way as it was typed', () => {
		expect(searchWords('developer, Node.js')).toEqual({
			words: [DEVELOPER, 'Node.js'],
			varied: [DEVELOPER]
		});
	});

	it.each([
		'marketing manager',
		'"frontend developer"',
		'developer -senior',
		'developer OR designer'
	])('adds nothing to %s', (terms) => expect(searchWords(terms)).toBeNull());
});
