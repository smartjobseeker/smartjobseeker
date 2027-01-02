/**
 * The town an imported job is in. Its location is a free text, and `resolvePlaceText`
 * (`../places.ts`) reads only one that starts with the place: no address ("Dorpsstraat 1,
 * 3500 AA Utrecht"), no "NL - Amsterdam", and no city another country has as well
 * ("Plymouth").
 *
 * It looks in the country the text names, else in the ones where the reader can work. A
 * wrong town does more harm than none, as its distance can put a job out of reach. So:
 *
 * - of places with one name it takes the one in the province the text names, else one ten
 *   times the size of the next. Without a country that holds for places abroad as well:
 *   Kiel and Bath are hamlets in the Netherlands too;
 * - what comes after the town has to say where it is, unless the town is a big city;
 * - a text that lists places far from each other has none.
 */
import { distanceKm } from '#lib/data/places.ts';
import {
	barePlaceText,
	BIG_CITY,
	citiesNamed,
	type CityIndex,
	type CityPoint,
	locationParts,
	outgrows,
	placeNames,
	readCities,
	reallyCalled
} from '#lib/server/ats/coords.ts';
import { locationPlaces } from '#lib/server/ats/geo.ts';

export type Town = Pick<CityPoint, 'lat' | 'lon' | 'country'>;

/** Towns further apart than this are two places to work. */
const NEARBY_KM = 50;

const isNear = (a: Town, b: Town): boolean =>
	distanceKm([a.lat, a.lon], [b.lat, b.lon]) <= NEARBY_KM;

/** What joins two places in one part of a text: "Zeist en Utrecht". */
const JOINED = /\s+(?:&|\+|or|and|of|en|oder|und|ou|et)\s+/i;

const POSTCODE_ALONE = /^\d{4,5}(?:\s?[A-Z]{2})?$/;

/**
 * The city of "1000 Amsterdam Havenkant": after a postcode it comes first, and the rest is
 * a part of it. Every name it can have, the longest first.
 */
function afterPostcode(part: string): string[] {
	const words = placeNames(part)[0]?.split(' ') ?? [];
	return /^\d{4,5}\D/.test(part)
		? words.slice(1).map((_, i) => words.slice(0, -1 - i).join(' '))
		: [];
}

/** The places a text lists, each in its parts, with the joined ones apart. */
function listedPlaces(text: string, isName: (part: string) => boolean): string[][] {
	return locationParts(text).flatMap((parts) => {
		const places: string[][] = [[]];
		for (const part of parts) {
			const [first, ...more] = isName(part) ? [part] : part.split(JOINED);
			places.at(-1)!.push(first);
			for (const next of more) places.push([next]);
		}
		return places;
	});
}

/** `findTowns` for one text, in an index that has every place it can name. */
export function townIn(text: string, near: string[], index: CityIndex): Town | null {
	const { countries } = locationPlaces(text);
	if (countries.length > 1) return null;
	const where = countries.length ? countries : near;

	const areas = (part: string) => placeNames(part).flatMap((name) => index.areas.get(name) ?? []);
	const isProvinceOf = (part: string, town: CityPoint) =>
		placeNames(part).some((name) => name === town.adminCode || town.admin.includes(name));

	/** The city of a name, in a place that says `names`. */
	const named = (name: string, names: string[]): CityPoint | null => {
		const known = where
			.flatMap((country) => citiesNamed(name, country, names, index))
			// GeoNames has odd names for small places too, "Bradford" for Bredevoort, and a
			// city's airport: "FRA".
			.filter((c) => c.name === name || (c.population >= BIG_CITY && name.length > 3))
			.sort((a, b) => b.population - a.population);
		const [first, ...others] = reallyCalled(name, known);
		if (!first || others.some((c) => !outgrows(first, c) && !isNear(first, c))) return null;
		if (countries.length || names.some((n) => n !== name && first.admin.includes(n))) return first;
		const abroad = index.cities.get(name)!.filter((c) => c.name === name);
		return abroad.some((c) => !where.includes(c.country) && outgrows(c, first)) ? null : first;
	};

	const townOf = (parts: string[]): CityPoint | null => {
		const names = parts.flatMap(placeNames);
		const find = (read: (part: string) => string[]) =>
			parts.map((part) => {
				for (const name of read(part)) {
					const town = named(name, names);
					if (town) return town;
				}
				return null;
			});
		let towns = find(placeNames);
		const whole = towns.some(Boolean);
		if (!whole) towns = find(afterPostcode).map((c) => (c && c.population >= BIG_CITY ? c : null));
		const at = towns.findIndex(Boolean);
		const town = towns[at];
		if (!town) return null;

		/** Says nothing about a place, or which country it is. */
		const isPlain = (part: string) =>
			!barePlaceText(part) ||
			POSTCODE_ALONE.test(part) ||
			part === town.country ||
			areas(part).some((a) => a.kind === 'country' && a.country === town.country);

		// "Eemshaven, Groningen": the province, not its capital, after a name we don't know.
		const before = parts.slice(0, at).every((part) => isPlain(part) || /\d/.test(part));
		if (!before && areas(parts[at]).some((a) => a.kind === 'admin')) return null;

		const after = parts.slice(at + 1).every((part, i) => {
			if (isPlain(part) || isProvinceOf(part, town)) return true;
			const other = towns[at + 1 + i];
			return other ? isNear(town, other) : whole && town.population >= BIG_CITY;
		});
		return after ? town : null;
	};

	const isName = (part: string) => index.cities.has(placeNames(part)[0]) || areas(part).length > 0;
	const places = listedPlaces(text, isName).map((parts) => ({ parts, town: townOf(parts) }));
	const town = places.find((p) => p.town)?.town;
	if (!town) return null;
	const together = places.every((place) =>
		place.town
			? isNear(town, place.town)
			: // A place we don't know in another province: "Plainsboro, NJ; Redwood City, CA".
				!place.parts.some(
					(part) =>
						!isProvinceOf(part, town) &&
						areas(part).some((a) => a.kind === 'admin' && a.country === town.country)
				)
	);
	return together ? { lat: town.lat, lon: town.lon, country: town.country } : null;
}

/**
 * The town of each text that has one, by text. `near` is where the reader can work. One
 * read of the gazetteer for all of them: the feed's `cityIndex` is too big for the web app.
 */
export async function findTowns(texts: string[], near: string[]): Promise<Map<string, Town>> {
	const names = new Set(
		texts
			.flatMap((text) => locationParts(text).flat())
			.flatMap((part) => [part, ...part.split(JOINED)])
			.flatMap((part) => [...placeNames(part), ...afterPostcode(part)])
	);
	if (!names.size) return new Map();
	const index = await readCities([...names]);
	return new Map(
		texts.flatMap((text) => {
			const town = townIn(text, near, index);
			return town ? [[text, town] as const] : [];
		})
	);
}
