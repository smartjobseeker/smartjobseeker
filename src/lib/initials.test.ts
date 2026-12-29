import { describe, expect, it } from 'vitest';
import { initials } from './initials';

const email = 'someone@example.com';

describe('initials', () => {
	it.each([
		['Anna Berg', 'AB'],
		['Anna van der Berg', 'AB'],
		['anna berg', 'AB'],
		['  Anna   Berg ', 'AB'],
		['Anna', 'A'],
		['Élodie Østergaard', 'ÉØ'],
		['Anna - (Berg)', 'AB']
	])('gives %j as %s', (name, expected) => {
		expect(initials({ name, email })).toBe(expected);
	});

	it.each([null, undefined, '', '   ', '🙂'])('falls back to the email for the name %j', (name) => {
		expect(initials({ name, email })).toBe('S');
	});
});
