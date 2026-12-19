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
 */
import { queryRawDirect as queryRaw, sql } from '#lib/server/db/index.ts';
import { foldPlaceName } from '#lib/data/places.ts';
import type { AtsLocation } from './types.js';

interface CityPoint {
	country: string;
	lat: number;
	lon: number;
	population: number;
	/** Its province's folded names, to tell "Den Hoorn, Zuid-Holland" from Texel's. */
	admin: string[];
}

/** Folded name to the cities carrying it, the most populous first. */
export type CityIndex = Map<string, CityPoint[]>;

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
		admin_names?: string[] | null;
	}>
): CityIndex {
	const index: CityIndex = new Map();
	for (const r of rows) {
		const point = {
			country: r.country_code,
			lat: r.lat,
			lon: r.lon,
			population: Number(r.population),
			admin: r.admin_names ?? []
		};
		for (const name of new Set(r.names)) {
			const list = index.get(name);
			if (list) list.push(point);
			else index.set(name, [point]);
		}
	}
	for (const list of index.values()) list.sort((a, b) => b.population - a.population);
	return index;
}

export function cityIndex(): Promise<CityIndex> {
	if (!cached || Date.now() - cached.at > TTL_MS) {
		const index = queryRaw<{
			country_code: string;
			lat: number;
			lon: number;
			population: string;
			names: string[];
			admin_names: string[] | null;
		}>(sql`
			SELECT p.country_code, p.lat, p.lon, p.population, p.names, a.names AS admin_names
			FROM places p
			LEFT JOIN places a
				ON a.kind = 'admin' AND a.country_code = p.country_code AND a.admin1 = p.admin1
			WHERE p.kind IN ('city', 'town') AND p.lat IS NOT NULL AND p.lon IS NOT NULL
				AND p.country_code IS NOT NULL
			ORDER BY p.id`).then(buildCityIndex);
		cached = { at: Date.now(), index };
		// A failed read is not kept: the next board tries again.
		index.catch(() => {
			cached = null;
		});
	}
	return cached.index;
}

/** Where a location text breaks into names: "Amsterdam, Noord-Holland", "Netherlands > Almere". */
const PARTS = /\s*(?:[,;|>/()]|\s[-–]\s)\s*/;

/**
 * A postcode before the place, as in an address ("3511 ED Utrecht", "10115
 * Berlin", "75008 Paris"): four or five digits, a Dutch postcode's two letters
 * with them, and a space before the name.
 */
const POSTCODE = /^\d{4,5}(?:\s?[A-Z]{2})?\s+(?=\p{L})/u;

/**
 * The location's city in the gazetteer, in its own country: its `city` field
 * first, then each part of its text in order. Of places with that name, one
 * in a province the text names wins ("Den Hoorn, Zuid-Holland" is by Delft,
 * not on Texel), then the most populous. Null when it names none.
 */
export function locate(
	location: Pick<AtsLocation, 'text' | 'city' | 'countryCode'>,
	index: CityIndex
): { lat: number; lon: number } | null {
	const country = location.countryCode?.toUpperCase();
	if (!country) return null;
	const names = [location.city, ...(location.text ?? '').split(PARTS)]
		.map((n) => foldPlaceName((n ?? '').replace(POSTCODE, '')))
		.filter(Boolean);
	for (const name of new Set(names)) {
		const hits = index.get(name)?.filter((c) => c.country === country) ?? [];
		const hit = hits.find((c) => c.admin.some((a) => names.includes(a))) ?? hits[0];
		if (hit) return { lat: round(hit.lat), lon: round(hit.lon) };
	}
	return null;
}

/** Four decimals is 11 m: plenty for a commute, and it keeps the jsonb small. */
const round = (n: number) => Math.round(n * 1e4) / 1e4;
