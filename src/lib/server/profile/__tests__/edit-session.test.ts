import { describe, expect, it } from 'vitest';
import { replacedMost } from '../edit-session.ts';

describe('replacedMost', () => {
	it.each([
		['another text of the same length', 'Builds harbour maps', 'Teaches sailing now'],
		['a longer text', 'Lead', 'Head of the harbour office'],
		['one key', 'https://example.com/alex', '`'],
		['nothing', 'Builds harbour maps', null]
	])('is true for a text replaced by %s', (_, before, after) => {
		expect(replacedMost(before, after)).toBe(true);
	});

	it.each([
		['typing on', 'Builds harb', 'Builds harbour maps'],
		['a sentence put in front', 'Builds harbour maps.', 'Sails a lot. Builds harbour maps.'],
		['a word changed in the middle', 'Builds harbour maps', 'Builds river maps'],
		['the first text of an empty field', null, 'Builds harbour maps'],
		['a stray key taken out', '`', 'Builds harbour maps']
	])('is false for %s', (_, before, after) => {
		expect(replacedMost(before, after)).toBe(false);
	});
});
