import { describe, expect, it } from 'vitest';
import { buildCityIndex } from '#lib/server/ats/coords.ts';
import { townIn } from '../job-town';

const city = (
	country_code: string,
	admin: string,
	population: number,
	[lat, lon]: [number, number],
	...names: string[]
) => ({ country_code, admin_names: [admin], population, lat, lon, names });
const area = (kind: 'country' | 'admin', country_code: string, ...names: string[]) => ({
	kind,
	country_code,
	names
});

const index = buildCityIndex(
	[
		city('NL', 'noord holland', 740_000, [52.37, 4.89], 'amsterdam'),
		city('NL', 'utrecht', 376_000, [52.09, 5.12], 'utrecht'),
		city('NL', 'utrecht', 66_000, [52.08, 5.24], 'zeist'),
		city('NL', 'utrecht', 9_000, [52.27, 4.97], 'abcoude'),
		city('NL', 'groningen', 245_000, [53.22, 6.57], 'groningen'),
		city('NL', 'limburg', 16_000, [50.94, 5.8], 'beek'),
		city('NL', 'gelderland', 3_000, [51.9, 6.18], 'beek'),
		city('NL', 'gelderland', 1_500, [51.94, 6.62], 'bredevoort', 'bradford'),
		city('NL', 'drenthe', 0, [52.85, 6.75], 'kiel'),
		city('DE', 'schleswig holstein', 250_000, [54.32, 10.13], 'kiel'),
		city('GB', 'england', 264_000, [50.37, -4.14], 'plymouth'),
		city('US', 'minnesota', 79_000, [45.01, -93.46], 'plymouth')
	],
	[
		area('country', 'NL', 'netherlands', 'nederland'),
		area('admin', 'NL', 'utrecht'),
		area('admin', 'NL', 'groningen'),
		area('admin', 'NL', 'gelderland'),
		area('admin', 'NL', 'noord holland')
	]
);
const AMSTERDAM = 52.37;
const UTRECHT = 52.09;
const ZEIST = 52.08;
const at = (text: string, ...near: string[]) =>
	townIn(text, near.length ? near : ['NL'], index)?.lat ?? null;

describe('the town an imported job is in', () => {
	it.each([
		['Dorpsstraat 1, 3500 AA Utrecht', UTRECHT],
		['3500 Utrecht', UTRECHT],
		['1000 Amsterdam Havenkant', AMSTERDAM],
		['NL - Amsterdam', AMSTERDAM],
		['Amsterdam, Nederland (hybrid)', AMSTERDAM],
		['Utrecht Office, Kantoorweg 12', UTRECHT],
		['Remote', null],
		['3500 AA', null]
	])('%s', (text, lat) => {
		expect(at(text)).toBe(lat);
	});

	it('looks where the reader can work', () => {
		expect(at('Plymouth', 'GB')).toBe(50.37);
		expect(at('Plymouth', 'US')).toBe(45.01);
		expect(at('Plymouth', 'GB', 'US')).toBeNull();
		expect(at('Plymouth')).toBeNull();
	});

	it('leaves a hamlet that shares its name with a city abroad, unless the country is named', () => {
		expect(at('Kiel')).toBeNull();
		expect(at('Kiel, Netherlands')).toBe(52.85);
	});

	it('needs the province of a name that two towns have', () => {
		expect(at('Beek')).toBeNull();
		expect(at('Beek, Gelderland')).toBe(51.9);
	});

	it('does not go by the other names of a small place', () => {
		expect(at('Bredevoort')).toBe(51.94);
		expect(at('Bradford')).toBeNull();
	});

	it('wants to understand what comes after a small place', () => {
		expect(at('Abcoude, Utrecht')).toBe(52.27);
		expect(at('Abcoude, Westkant')).toBeNull();
		expect(at('Amsterdam, Westkant')).toBe(AMSTERDAM);
	});

	it('does not take a province for its capital', () => {
		expect(at('Groningen')).toBe(53.22);
		expect(at('Eemshaven, Groningen')).toBeNull();
		expect(at('Havenweg 3, Groningen')).toBe(53.22);
	});

	it('takes the first of places close together, and none of places far apart', () => {
		expect(at('Zeist en Utrecht')).toBe(ZEIST);
		expect(at('Zeist; Amsterdam')).toBe(ZEIST);
		expect(at('Amsterdam or Groningen')).toBeNull();
		expect(at('Amsterdam | Groningen')).toBeNull();
		// Not on the map, but in another province.
		expect(at('Eibergen, Gelderland; Amsterdam, Noord-Holland')).toBeNull();
		expect(at('Amsterdam, Netherlands; Berlin, Germany')).toBeNull();
	});
});
