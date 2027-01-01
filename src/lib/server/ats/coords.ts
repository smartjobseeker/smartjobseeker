/**
 * A position for each posting location, from the `places` gazetteer
 * (planning/STRUCTURED-LOCATIONS.md, Phase 4): what lets stage 2 hold a hybrid
 * or on-site job to a radius around the user's city. The sweep writes it into
 * `ats_postings.locations[].lat/lon`; a location it cannot place has none,
 * and stage 2 reads such a posting by its country, as before.
 *
 * Only cities, and only in the location's own country: a location without a
 * country is not placed, since "Cambridge" alone is in two. Cities, and the
 * towns loaded for some countries (`TOWN_COUNTRIES` in oss
 * `scripts/load-places.ts`), only, because a province's centre is not where
 * its jobs are: "Noord-Holland" stays a country-level location. A tie in
 * population goes to the lower id.
 *
 * An imported job's location is a free text that often names no country:
 * `../job/job-town.ts` looks that up, in the same gazetteer.
 */
import { queryRawDirect as queryRaw, sql } from '#lib/server/db/index.ts';
import { foldPlaceName } from '#lib/data/places.ts';
import type { AtsLocation } from './types.js';

export interface CityPoint {
	/** Its own folded name, beside the ones in other languages. */
	name: string;
	country: string;
	lat: number;
	lon: number;
	population: number;
	/** Its province's folded names, to tell "Den Hoorn, Zuid-Holland" from Texel's. */
	admin: string[];
	/** And its letters where it has them, to tell "Portland, ME" from Oregon's. */
	adminCode: string | null;
}

/** A country, or a province of one. */
interface Area {
	kind: 'country' | 'admin';
	country: string;
}

export interface CityIndex {
	/** Folded name to the cities carrying it, the most populous first. */
	cities: Map<string, CityPoint[]>;
	/** And to the countries and provinces, those also by their letters: "ny". */
	areas: Map<string, Area[]>;
}

/** From this size a city is known by its name alone. */
export const BIG_CITY = 50_000;

/** One gazetteer read serves a whole night of boards; a reload of `places` is rare. */
const TTL_MS = 6 * 3_600_000;
let cached: { at: number; index: Promise<CityIndex> } | null = null;

export function buildCityIndex(
	rows: Array<{
		country_code: string;
		lat: number;
		lon: number;
		population: number | string;
		names: string[];
		admin1?: string | null;
		admin_names?: string[] | null;
	}>,
	areaRows: Array<{
		kind: Area['kind'];
		country_code: string;
		names: string[];
		admin1?: string | null;
	}> = []
): CityIndex {
	const letters = (admin1?: string | null) =>
		/^[A-Z]+$/.test(admin1 ?? '') ? admin1!.toLowerCase() : null;
	const cities: CityIndex['cities'] = new Map();
	const areas: CityIndex['areas'] = new Map();
	const add = <T>(map: Map<string, T[]>, names: string[], value: T) => {
		for (const name of new Set(names)) {
			const list = map.get(name);
			if (list) list.push(value);
			else map.set(name, [value]);
		}
	};
	for (const r of rows) {
		add(cities, r.names, {
			name: r.names[0],
			country: r.country_code,
			lat: r.lat,
			lon: r.lon,
			population: Number(r.population),
			admin: r.admin_names ?? [],
			adminCode: letters(r.admin1)
		});
	}
	for (const list of cities.values()) list.sort((a, b) => b.population - a.population);
	for (const r of areaRows) {
		const code = letters(r.admin1);
		add(areas, code ? [...r.names, code] : r.names, { kind: r.kind, country: r.country_code });
	}
	return { cities, areas };
}

/** The cities and towns of the gazetteer, or only those with one of `names`. */
export async function readCities(names?: string[]): Promise<CityIndex> {
	// `= ANY` and not `&&`: Postgres hashes a long list for the first alone.
	const asked = names
		? sql`AND EXISTS (SELECT 1 FROM unnest(p.names) n WHERE n = ANY(${sql.param(names)}::text[]))`
		: sql``;
	const [cities, areas] = await Promise.all([
		queryRaw<{
			country_code: string;
			lat: number;
			lon: number;
			population: string;
			names: string[];
			admin1: string | null;
			admin_names: string[] | null;
		}>(sql`
			SELECT p.country_code, p.lat, p.lon, p.population, p.names, p.admin1,
				a.names AS admin_names
			FROM places p
			LEFT JOIN places a
				ON a.kind = 'admin' AND a.country_code = p.country_code AND a.admin1 = p.admin1
			WHERE p.kind IN ('city', 'town') AND p.lat IS NOT NULL AND p.lon IS NOT NULL
				AND p.country_code IS NOT NULL ${asked}
			ORDER BY p.id`),
		queryRaw<{
			kind: Area['kind'];
			country_code: string;
			names: string[];
			admin1: string | null;
		}>(sql`
			SELECT p.kind, p.country_code, p.names, p.admin1 FROM places p
			WHERE p.kind IN ('admin', 'country') ${asked}`)
	]);
	return buildCityIndex(cities, areas);
}

export function cityIndex(): Promise<CityIndex> {
	if (!cached || Date.now() - cached.at > TTL_MS) {
		const index = readCities();
		cached = { at: Date.now(), index };
		// A failed read is not kept: the next board tries again.
		index.catch(() => {
			if (cached?.index === index) cached = null;
		});
	}
	return cached.index;
}

/**
 * Parts of a place: "Almere, Flevoland, Netherlands", "Netherlands > Utrecht",
 * "Germany - Bonn", "NL-Amsterdam", "US-CA-Dublin".
 */
const PARTS = /\s*(?:[,>/()]|\s[-–]|[-–]\s|(?<=^(?:[A-Z]{2}-)?[A-Z]{2})[-–:])\s*/;

/**
 * A postcode next to a place: "3511 ED Utrecht", "75001 Paris", "Portland, ME 04101". Only as
 * a whole part with letters after or before it, since a postcode alone names no place.
 */
const POSTCODE =
	/^\d{4,5}(?:\s?[A-Z]{2})?\s+(?=\p{L})|(?<=\p{L})\s+\d{4,5}(?:-\d{4}|\s?[A-Z]{2})?$/gu;

/**
 * The places a text lists, each in its parts. Apart, since a province is only that of its
 * own place: "Springfield, Virginia; St. Louis, Missouri".
 */
export const locationParts = (text: string | null): string[][] =>
	(text ?? '')
		.trim()
		.split(/\s*[;|•]\s*/)
		.map((place) => place.split(PARTS).filter(Boolean));

/** Words around a place's name that are not part of it: "Zürich Metropolitan Area (Remote)". */
const AROUND_A_PLACE =
	/\b(?:greater|(?:metropolitan |metro |bay )?(?:area|region)|remote(?:-friendly)?|hybrid|on-?site|(?:(?:all|any|multiple|various|several) )?offices?|hq|headquarters)\b/gi;

/**
 * A location without the words around the place's name, to look up when the
 * text as written finds nothing. Only then: "Greater Noida" is a city. Empty
 * when there are no other words: "Remote".
 */
export const barePlaceText = (text: string): string =>
	text
		.replace(AROUND_A_PLACE, ' ')
		.replace(/\(\s*\)/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

/**
 * The names a part can have in the gazetteer, folded and without a postcode: as it is
 * written, then without the words around it.
 */
export const placeNames = (part: string): string[] =>
	[part, barePlaceText(part)]
		.map((name) => foldPlaceName(name.replace(POSTCODE, '')))
		.filter((name, i, all) => name && all.indexOf(name) === i);

/** One so much bigger that it is the one people mean. */
export const outgrows = (a: CityPoint, b: CityPoint): boolean =>
	a.population > 0 && a.population >= 10 * b.population;

/**
 * Of cities a name can stand for, the most populous first, those really called that:
 * "Greenfield" is another name of Greenwood in the same state. All of them when the biggest
 * is so much bigger that it is the one people mean: "Den Bosch".
 */
export function reallyCalled(name: string, cities: CityPoint[]): CityPoint[] {
	const own = cities.filter((c) => c.name === name);
	return own.length && !outgrows(cities[0], own[0]) ? own : cities;
}

/**
 * The cities a name can stand for in one country, the likeliest first, in a text that
 * says `names`: those in the province it names, when there are any.
 *
 * A country's or a province's own name is a city's only when the city is in it ("New York"),
 * or is very big and really called that ("Singapore"). "Mojave, California" is not California
 * in Maryland, and GeoNames has "USA" as a name of Concord, North Carolina. And in the US a
 * state is never beside the truth, as a province is elsewhere ("Nijmegen, Noord-Brabant"):
 * "Akron, NY" is not in Ohio.
 */
export function citiesNamed(
	name: string,
	country: string,
	names: string[],
	index: CityIndex
): CityPoint[] {
	const cities = index.cities.get(name)?.filter((c) => c.country === country) ?? [];
	const areas = (n: string) => index.areas.get(n)?.filter((a) => a.country === country) ?? [];
	// "D.C." folds to "d c".
	const others = names.filter((n) => n !== name).map((n) => (n === 'd c' ? 'dc' : n));
	const inProvince = cities.filter((c) =>
		others.some((n) => n === c.adminCode || c.admin.includes(n))
	);
	if (inProvince.length) return reallyCalled(name, inProvince);
	if (areas(name).length) {
		return cities.filter((c) =>
			c.admin.includes(name)
				? c.name === name || c.population >= BIG_CITY
				: c.name === name && c.population >= 10 * BIG_CITY
		);
	}
	const elsewhere =
		country === 'US' && others.some((n) => areas(n).some((a) => a.kind === 'admin'));
	return elsewhere ? [] : reallyCalled(name, cities);
}

/**
 * The location's city in the gazetteer, in its own country: its `city` field
 * first, then each part of its text in order. Null without a country:
 * "Cambridge" is in two of them.
 */
export function locate(
	location: Pick<AtsLocation, 'text' | 'city' | 'countryCode'>,
	index: CityIndex
): { lat: number; lon: number } | null {
	const country = location.countryCode?.toUpperCase();
	if (!country) return null;
	const places = locationParts(location.text).map((parts) => parts.flatMap(placeNames));
	const [city] = placeNames(location.city ?? '');
	if (city) {
		places.unshift([city, ...(places.find((names) => names.includes(city)) ?? places.flat())]);
	}
	for (const names of places) {
		for (const name of new Set(names)) {
			const [hit] = citiesNamed(name, country, names, index);
			if (hit) return { lat: round(hit.lat), lon: round(hit.lon) };
		}
	}
	return null;
}

/** Four decimals is 11 m: plenty for a commute, and it keeps the jsonb small. */
const round = (n: number) => Math.round(n * 1e4) / 1e4;
