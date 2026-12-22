import { describe, expect, it } from 'vitest';
import { linkLabel, matchPerson, normalisePersonName, telHref } from '../people';

describe('normalisePersonName', () => {
	it('drops case, accents, punctuation and extra space', () => {
		expect(normalisePersonName('  José   van der Berg ')).toBe('jose van der berg');
		expect(normalisePersonName("O'Brien-Smith")).toBe('o brien smith');
	});
});

describe('matchPerson', () => {
	const people = [
		{ id: 1, name: 'Alex Morgan' },
		{ id: 2, name: 'Sam Lee' },
		{ id: 3, name: 'Sam Patel' }
	];

	it('finds a whole name whatever its case and accents', () => {
		expect(matchPerson('alex  MORGAN', people)?.id).toBe(1);
	});

	it('finds a first name when one person has it', () => {
		expect(matchPerson('Alex', people)?.id).toBe(1);
	});

	it('finds nobody for a first name two people share', () => {
		expect(matchPerson('Sam', people)).toBeNull();
	});

	it('finds nobody for a full name that is not theirs', () => {
		expect(matchPerson('Alex Smith', people)).toBeNull();
		expect(matchPerson('', people)).toBeNull();
	});
});

describe('linkLabel', () => {
	it('names the sites people are usually found on', () => {
		expect(linkLabel('https://www.linkedin.com/in/someone')).toBe('LinkedIn');
		expect(linkLabel('https://nl.linkedin.com/in/someone')).toBe('LinkedIn');
		expect(linkLabel('https://github.com/someone')).toBe('GitHub');
	});

	it('shows the host of any other', () => {
		expect(linkLabel('https://www.example.com/about')).toBe('example.com');
		expect(linkLabel('not a url')).toBe('not a url');
	});
});

describe('telHref', () => {
	it('keeps the digits and a leading plus', () => {
		expect(telHref('+31 6 12-34 56 78')).toBe('tel:+31612345678');
		expect(telHref('06 1234 5678')).toBe('tel:0612345678');
	});

	it('leaves out the (0) that is not dialled after a country code', () => {
		expect(telHref('+31 (0)6 12-34 56 78')).toBe('tel:+31612345678');
		expect(telHref('0031 (0)6 1234 5678')).toBe('tel:0031612345678');
		expect(telHref('(0)6 1234 5678')).toBe('tel:0612345678');
		expect(telHref('+1 (020) 555 0100')).toBe('tel:+10205550100');
	});

	it('reads a country code in brackets', () => {
		expect(telHref('(+31) 6 1234 5678')).toBe('tel:+31612345678');
		expect(telHref(' (+31) (0)6 1234 5678')).toBe('tel:+31612345678');
		expect(telHref('(0031) (0)6 1234 5678')).toBe('tel:0031612345678');
	});
});
