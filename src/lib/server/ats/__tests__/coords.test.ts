import { describe, expect, it } from 'vitest';
import { buildCityIndex, locate } from '../coords.js';

const index = buildCityIndex([
	{ country_code: 'NL', lat: 52.374, lon: 4.88969, population: 741636, names: ['amsterdam'] },
	{
		country_code: 'NL',
		lat: 52.37025,
		lon: 5.21413,
		population: 196932,
		names: ['almere stad', 'almere']
	},
	{ country_code: 'GB', lat: 52.2, lon: 0.11667, population: 128488, names: ['cambridge'] },
	{ country_code: 'US', lat: 42.3751, lon: -71.10561, population: 105162, names: ['cambridge'] },
	{ country_code: 'US', lat: 44.0582, lon: -121.31531, population: 100000, names: ['remote'] }
]);

describe('locate (planning/STRUCTURED-LOCATIONS.md, Phase 4)', () => {
	it('places the city field, or a part of the text, in its own country', () => {
		expect(
			locate(
				{ text: 'Amsterdam, Noord-Holland, Netherlands', city: null, countryCode: 'NL' },
				index
			)
		).toEqual({
			lat: 52.374,
			lon: 4.8897
		});
		expect(
			locate({ text: 'Netherlands > Almere', city: null, countryCode: 'NL' }, index)?.lon
		).toBe(5.2141);
		expect(
			locate({ text: 'Cambridge, MA', city: 'Cambridge', countryCode: 'US' }, index)?.lat
		).toBe(42.3751);
	});

	it('takes the place in the province the text names, then the most populous', () => {
		const hoorn = buildCityIndex([
			{
				country_code: 'NL',
				lat: 53.0167,
				lon: 4.7667,
				population: 0,
				names: ['den hoorn'],
				admin_names: ['north holland', 'noord holland']
			},
			{
				country_code: 'NL',
				lat: 52.0,
				lon: 4.3333,
				population: 0,
				names: ['den hoorn'],
				admin_names: ['south holland', 'zuid holland']
			}
		]);
		const at = (text: string) => locate({ text, city: null, countryCode: 'NL' }, hoorn)?.lat;
		expect(at('Den Hoorn, Zuid-Holland, Nederland')).toBe(52);
		expect(at('Den Hoorn, Noord-Holland, Nederland')).toBe(53.0167);
		// No province named: the first, as the index orders them.
		expect(at('Den Hoorn')).toBe(53.0167);
	});

	it('reads past a postcode in front of the place', () => {
		const at = (text: string) => locate({ text, city: null, countryCode: 'NL' }, index)?.lat;
		expect(at('Stationsplein 32, 1012 AB Amsterdam')).toBe(52.374);
		expect(at('1012AB Amsterdam')).toBe(52.374);
		expect(at('1012 Amsterdam')).toBe(52.374);
		// A postcode alone names no place.
		expect(at('1012AB')).toBeUndefined();
	});

	it('places nothing without a country, or in another one', () => {
		expect(locate({ text: 'Cambridge', city: 'Cambridge', countryCode: null }, index)).toBeNull();
		expect(locate({ text: 'Remote, Portugal', city: null, countryCode: 'PT' }, index)).toBeNull();
		expect(locate({ text: 'Home Based - EMEA', city: null, countryCode: 'NL' }, index)).toBeNull();
	});
});
