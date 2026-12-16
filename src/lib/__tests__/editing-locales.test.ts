import { describe, expect, test } from 'vitest';
import { editingLocales } from '#lib/resume-translations.ts';

describe('editingLocales', () => {
	test('with no pick, the base plus every language the profile has translations in', () => {
		expect(editingLocales(undefined, ['de'])).toEqual(['en', 'de']);
	});

	test('with no pick and no translations, only the base', () => {
		expect(editingLocales(undefined, [])).toEqual(['en']);
	});

	test('a pick wins over what is translated, so hiding a translated language sticks', () => {
		expect(editingLocales(['nl'], ['nl', 'de'])).toEqual(['en', 'nl']);
	});

	test('an empty pick is a pick: just the base', () => {
		expect(editingLocales([], ['nl'])).toEqual(['en']);
	});

	test('the base is always first and the rest keep the registry order', () => {
		expect(editingLocales(['es', 'nl', 'en'], [])).toEqual(['en', 'nl', 'es']);
	});

	test('unknown codes and junk are dropped', () => {
		expect(editingLocales(['xx', 3, null, 'fr'], [])).toEqual(['en', 'fr']);
	});
});
