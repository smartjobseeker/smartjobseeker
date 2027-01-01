import { describe, expect, it } from 'vitest';
import { barePlaceText, buildCityIndex, locate } from '../coords.js';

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

describe('a city in a text that says more than its name', () => {
	const city = (
		country_code: string,
		admin1: string,
		admin: string,
		population: number,
		lat: number,
		...names: string[]
	) => ({ country_code, admin1, admin_names: [admin], population, lat, lon: 0, names });
	const state = (admin1: string, ...names: string[]) => ({
		kind: 'admin' as const,
		country_code: 'US',
		admin1,
		names
	});
	const world = buildCityIndex(
		[
			city('US', 'OR', 'oregon', 650_000, 45, 'portland'),
			city('US', 'ME', 'maine', 68_000, 43, 'portland'),
			city('US', 'NY', 'new york', 8_800_000, 40, 'new york city', 'new york', 'ny'),
			city('US', 'MD', 'maryland', 12_000, 38, 'california'),
			city('US', 'NC', 'north carolina', 88_000, 35, 'concord', 'usa'),
			city('US', 'MO', 'missouri', 170_000, 37.2, 'springfield'),
			city('US', 'VA', 'virginia', 30_000, 38.8, 'springfield'),
			city('US', 'IN', 'indiana', 55_000, 39.6, 'greenwood', 'greenfield'),
			city('US', 'IN', 'indiana', 21_000, 39.8, 'greenfield'),
			city('US', 'DC', 'district of columbia', 690_000, 38.9, 'washington', 'washington dc'),
			city('SG', '', '', 5_600_000, 1.3, 'singapore'),
			city('NL', '06', 'noord brabant', 160_000, 51.7, 's hertogenbosch', 'den bosch'),
			city('NL', '03', 'gelderland', 0, 52, 'den bosch'),
			city('NL', '03', 'gelderland', 177_000, 51.8, 'nijmegen')
		],
		[
			{ kind: 'country', country_code: 'US', names: ['united states', 'usa'] },
			{ kind: 'country', country_code: 'SG', names: ['singapore'] },
			{ kind: 'admin', country_code: 'NL', admin1: '06', names: ['noord brabant'] },
			state('OR', 'oregon'),
			state('ME', 'maine'),
			state('NY', 'new york'),
			state('CA', 'california'),
			state('VA', 'virginia'),
			state('IN', 'indiana')
		]
	);
	const at = (text: string, countryCode = 'US', city: string | null = null) =>
		locate({ text, city, countryCode }, world)?.lat;

	it('reads the letters of a state', () => {
		expect(at('Portland, ME')).toBe(43);
		expect(at('Portland, ME 04101')).toBe(43);
		expect(at('US-ME-Portland')).toBe(43);
		expect(at('Washington, D.C.')).toBe(38.9);
		expect(at('Portland')).toBe(45);
	});

	it('finds no city in a state that has none by that name, but does in a wrong province', () => {
		expect(at('Portland, VA')).toBeUndefined();
		expect(at('Nijmegen, Noord-Brabant', 'NL')).toBe(51.8);
	});

	it('takes no town for the state or the country it shares a name with', () => {
		expect(at('Mojave, California')).toBeUndefined();
		expect(at('Remote, USA')).toBeUndefined();
		expect(at('Astoria, New York')).toBe(40);
		expect(at('New York')).toBe(40);
		expect(at('Washington')).toBe(38.9);
		expect(at('Singapore', 'SG')).toBe(1.3);
	});

	it('goes by the name a city really has, unless another is far bigger', () => {
		expect(at('Greenfield, IN')).toBe(39.8);
		expect(at('Den Bosch', 'NL')).toBe(51.7);
	});

	it('reads each place of a list with its own state', () => {
		expect(at('Springfield, VA; St. Louis, MO')).toBe(38.8);
		expect(at('Springfield, VA | Portland, OR')).toBe(38.8);
		expect(at('St. Louis, MO; Springfield, VA', 'US', 'Springfield')).toBe(38.8);
	});

	it('looks past the words around a name', () => {
		expect(at('New York Office (HQ)')).toBe(40);
		expect(at('Hybrid- Portland, OR')).toBe(45);
	});
});

describe('barePlaceText', () => {
	it.each([
		['Zürich Metropolitan Area (Remote)', 'Zürich'],
		['San Francisco Bay Area', 'San Francisco'],
		['Greater Boston Area', 'Boston'],
		['Berlin HQ', 'Berlin'],
		['Veldhoven', 'Veldhoven'],
		['All offices', ''],
		['Remote', '']
	])('%s is looked up as %s', (text, bare) => {
		expect(barePlaceText(text)).toBe(bare);
	});
});
