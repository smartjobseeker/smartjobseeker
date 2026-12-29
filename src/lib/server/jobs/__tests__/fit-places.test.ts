import { describe, expect, it } from 'vitest';
import { fitPlaces } from '../fit-places.ts';

describe('fitPlaces', () => {
	it('leaves what fits as it is', () => {
		expect(fitPlaces('Utrecht, Netherlands')).toBe('Utrecht, Netherlands');
		expect(fitPlaces('')).toBe('');
		expect(fitPlaces('a; b', 4)).toBe('a; b');
	});

	it('cuts after a whole place, not at the comma inside one', () => {
		expect(fitPlaces('AUSTIN, TX / NASHVILLE, TN / PORTLAND, OR', 30)).toBe(
			'AUSTIN, TX / NASHVILLE, TN'
		);
		expect(fitPlaces('Austin, TX; Nashville, TN; Portland, OR', 30)).toBe(
			'Austin, TX; Nashville, TN'
		);
	});

	it('keeps a place that ends right where the room does', () => {
		expect(fitPlaces('Paris; Rome; Oslo', 11)).toBe('Paris; Rome');
	});

	it('does not cut off nearly all of it at an early separator', () => {
		expect(fitPlaces('Remote | Amsterdam, Rotterdam, Utrecht', 30)).toBe(
			'Remote | Amsterdam, Rotterdam'
		);
	});

	it('cuts at a comma, then at a word, where there is nothing better', () => {
		expect(fitPlaces('Paris, Rome, Oslo', 14)).toBe('Paris, Rome');
		expect(fitPlaces('Somewhere in the north', 15)).toBe('Somewhere in');
		expect(fitPlaces('x'.repeat(20), 10)).toBe('x'.repeat(10));
	});

	it('fits a long list into the column', () => {
		const list = Array.from({ length: 30 }, (_, i) => `CITY ${i}, UNITED STATES`).join(' / ');
		const cut = fitPlaces(list);
		expect(cut.length).toBeLessThanOrEqual(255);
		expect(cut).toMatch(/UNITED STATES$/);
	});
});
