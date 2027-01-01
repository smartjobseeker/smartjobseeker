/**
 * Where a profile can work: the countries and city circles its preferences and
 * its own address put in reach, and the work modes it wants.
 *
 * Read by the nightly job picks (cloud corpus-match/candidates.ts) and by the
 * preference fit of a match (preference-fit-store.ts), so the two agree on
 * what is too far away.
 */
import {
	COUNTRY_NAMES,
	COUNTRY_WORDS,
	countryFromLocation,
	locationPlaces,
	REGION_CODES
} from '#lib/server/ats/geo.ts';
import { LOCATION_FIT, type PreferencePart } from '#lib/preference-fit.ts';
import { canonicalJobTypes } from '#lib/salary/pay-fit.ts';
import {
	DEFAULT_RADIUS_KM,
	distanceKm,
	hasRadius,
	type Place,
	type PreferredPlace
} from '#lib/data/places.ts';

export type WorkMode = 'remote' | 'hybrid' | 'onsite';

export interface Circle {
	lat: number;
	lon: number;
	radiusKm: number;
	country: string;
}

/** The part of `match_config` that says where. */
export interface PreferredPlaces {
	/** Texts typed before the picker that are not a place yet. */
	locations: string | string[] | null;
	places: PreferredPlace[] | null;
}

const MODES: WorkMode[] = ['remote', 'hybrid', 'onsite'];

export function modesFrom(values: unknown): WorkMode[] {
	const list = Array.isArray(values) ? values : [];
	const out = new Set<WorkMode>();
	for (const v of list) {
		const w = String(v)
			.toLowerCase()
			.replace(/[^a-z]/g, '');
		if (w === 'onsite' || w === 'office' || w === 'inoffice') out.add('onsite');
		else if (MODES.includes(w as WorkMode)) out.add(w as WorkMode);
	}
	return [...out];
}

/**
 * The countries of the match settings' Preferred Locations: every picked
 * place's (a city's or a province's country, a region's members), and the
 * country each text not read as a place yet names (`countryFromLocation`).
 */
export function preferredCountries(config: PreferredPlaces | undefined): string[] {
	const texts = Array.isArray(config?.locations)
		? config.locations
		: (config?.locations ?? '').split(/[,;]/);
	return [
		...new Set([
			...(config?.places ?? []).flatMap((p) => p.countries),
			...texts.map((l) => countryFromLocation(String(l))).filter((c): c is string => !!c)
		])
	];
}

/**
 * The circles a hybrid or on-site job must fall in (Phase 4 of
 * planning/STRUCTURED-LOCATIONS.md): each picked city with its `radius_km`, or
 * `DEFAULT_RADIUS_KM`, and the profile's own city when Preferred Locations is
 * empty. `circleOnly` is the countries only a circle puts in reach: a job
 * there is held to the radius, while a picked country, province or region
 * (or a text not read as a place yet) keeps its whole country open.
 */
export function preferredCircles(
	config: PreferredPlaces | undefined,
	homePlace: Place | null | undefined
): { circles: Circle[]; circleOnly: string[] } {
	const places = config?.places ?? [];
	const texts = Array.isArray(config?.locations)
		? config.locations
		: (config?.locations ?? '').split(/[,;]/);
	const typed = texts.map((l) => String(l)).filter((l) => l.trim());
	const centres: PreferredPlace[] = places.length
		? places.filter(hasRadius)
		: !typed.length && homePlace && hasRadius(homePlace)
			? [homePlace]
			: [];
	const circles = centres.map((p) => ({
		lat: p.lat!,
		lon: p.lon!,
		radiusKm: p.radius_km ?? DEFAULT_RADIUS_KM,
		country: p.country!
	}));
	const open = new Set(
		preferredCountries({ locations: typed, places: places.filter((p) => !hasRadius(p)) })
	);
	return {
		circles,
		circleOnly: [...new Set(circles.map((c) => c.country))].filter((c) => !open.has(c))
	};
}

/** Where the profile lives: the picked place's country, else the one its Location text names. */
export function homeCountry(profile: { location: string | null; place: Place | null } | undefined) {
	return profile?.place?.country ?? countryFromLocation(profile?.location);
}

const ABROAD_EXAMPLES = [
	{ country: 'CA', text: 'Remote (Canada)' },
	{ country: 'US', text: 'Remote, US' },
	{ country: 'GB', text: 'Remote (UK)' },
	{ country: 'AU', text: 'Remote, Australia' },
	{ country: 'IN', text: 'Remote (India)' }
];

/**
 * Two ways a posting names a country, for the settings page to show as jobs
 * abroad: never one the reader lives in or picked.
 */
export function abroadExamples(countries: string[]): string[] {
	const abroad = ABROAD_EXAMPLES.filter((e) => !countries.includes(e.country));
	return (abroad.length >= 2 ? abroad : ABROAD_EXAMPLES).slice(0, 2).map((e) => e.text);
}

/** Everything about a profile that decides whether a job is within reach. */
export interface Reach {
	/** Countries a job may be in; empty when neither preferences nor address say. */
	countries: string[];
	workModes: WorkMode[];
	/** `match_config.remote_abroad`: remote jobs listed for other countries are fine. */
	remoteAbroad: boolean;
	circles: Circle[];
	circleOnly: string[];
}

/** What of a job says where it is. */
export interface JobPlace {
	title: string | null;
	company: string | null;
	office_location: string | null;
	work_location: unknown;
	job_types: unknown;
}

/** A title cut where a place may start: commas, brackets, bars, spaced dashes. */
const TITLE_SPLIT = /[,;|()[\]/:–—•]+|\s-\s/u;

/**
 * The countries a title is fenced to: "Senior Engineer - LATAM", "Engineer
 * (Canada)". The first piece is the job and is not read, and a piece counts
 * only when all of it is a country or a region.
 */
function titlePlaces(title: string | null): { codes: string[]; text: string | null } {
	const [, ...rest] = (title ?? '').split(TITLE_SPLIT).map((p) => p.trim());
	for (const piece of rest) {
		const name = piece.toLowerCase();
		const code = COUNTRY_WORDS[name] ?? COUNTRY_NAMES.get(name);
		const codes = REGION_CODES.get(name) ?? (code ? [code] : null);
		if (codes) return { codes, text: piece };
	}
	return { codes: [], text: null };
}

/**
 * Whether the location is where a client sits, not where the work is held to.
 * A freelance marketplace shows the client's country on a gig anyone can take,
 * and it never names the client's company.
 */
function isClientsLocation(job: JobPlace, modes: WorkMode[]): boolean {
	const types = canonicalJobTypes(job.job_types);
	return (
		!job.company &&
		types.length > 0 &&
		types.every((t) => t === 'contract') &&
		!modes.includes('hybrid') &&
		!modes.includes('onsite')
	);
}

/** The job's work modes they want, or all of them when they want none of these. */
function countedModes(modes: WorkMode[], reach: Reach): WorkMode[] {
	const wanted = modes.filter((m) => !reach.workModes.length || reach.workModes.includes(m));
	return wanted.length ? wanted : modes;
}

/**
 * Whether the job's location needs looking up on the map: it names no country
 * the reader knows ("Veldhoven"), or it is hybrid or on-site work with a city
 * to measure from.
 */
export function needsOffice(job: JobPlace, reach: Reach): boolean {
	const modes = modesFrom(job.work_location);
	if (!job.office_location || isClientsLocation(job, modes)) return false;
	const { countries, regions, anywhere } = locationPlaces(job.office_location);
	if (anywhere) return false;
	if (!countries.length && !regions.length) return true;
	return (
		!countedModes(modes, reach).includes('remote') &&
		countries.some((c) => reach.circleOnly.includes(c))
	);
}

/** Words around a place's name that are not part of it: "Zürich Metropolitan Area (Remote)". */
const AROUND_A_PLACE =
	/\b(?:greater|(?:metropolitan |metro |bay )?(?:area|region)|remote|hybrid|on-?site)\b/gi;

/**
 * A location without the words around the place's name, to look up when the
 * text as written finds nothing. Only then: "Greater Noida" is a city. Null
 * when that leaves nothing new to look up.
 */
export function barePlaceText(text: string): string | null {
	const bare = text
		.replace(AROUND_A_PLACE, ' ')
		.replace(/\(\s*\)/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return bare && bare !== text.trim() ? bare : null;
}

const COUNTRY_LABELS = new Intl.DisplayNames(['en'], { type: 'region' });

/** A location without its own "Remote", for a note that already says so: "Dallas, TX (Remote)". */
function withoutRemote(text: string): string {
	const rest = text
		.replace(/\(\s*remote\s*\)/gi, ' ')
		.replace(/^\s*remote\b(?:\s+(?:in|from|within)\b)?(?:\s+the\b)?[\s,;:|/–—-]*/i, '')
		.replace(/(?:[\s,;:|/–—-]+(?:or\s+)?)remote\s*$/i, '')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^\(([^()]*)\)$/, '$1');
	return rest || text;
}

/**
 * How well a job's place fits, for its preference fit. `office` is where its
 * location is on the map, when the gazetteer knows it.
 *
 * A job of several work modes counts by the best one they want: "Remote,
 * Hybrid" in Berlin is a remote job to someone in Haarlem.
 */
export function locationPart(
	job: JobPlace,
	reach: Reach,
	office: Pick<Place, 'lat' | 'lon' | 'country'> | null
): PreferencePart {
	const unknown: PreferencePart = { key: 'location', fit: null, note: null };
	const modes = modesFrom(job.work_location);
	const title = titlePlaces(job.title);
	// A gig that shows only where its client sits is open to anyone.
	const clients = isClientsLocation(job, modes);
	const listed = clients
		? { countries: [], regions: [], anywhere: modes.includes('remote') }
		: locationPlaces(job.office_location);
	const named = listed.anywhere ? [] : [...listed.countries, ...listed.regions];
	// Found on the map only, so the text does not say which country it is.
	const mapped = !named.length && !listed.anywhere ? (office?.country ?? null) : null;
	if (mapped) named.push(mapped);
	const codes = title.codes.length ? title.codes : named;
	if (!codes.length && listed.anywhere) {
		const note = clients && job.office_location ? `Client in ${job.office_location}` : null;
		return { key: 'location', fit: 1, note };
	}
	if (!codes.length || !reach.countries.length) return unknown;

	const where = title.text ?? job.office_location;
	const inReach = codes.some((c) => reach.countries.includes(c));
	const counted = countedModes(modes, reach);

	if (counted.includes('remote') || counted.length === 0) {
		if (inReach || reach.remoteAbroad) return { key: 'location', fit: 1, note: title.text };
		const country = mapped && !title.text ? `, ${COUNTRY_LABELS.of(mapped)}` : '';
		const place = withoutRemote(where ?? '') + country;
		return {
			key: 'location',
			fit: LOCATION_FIT.remoteAbroad,
			note: counted.length ? `Remote, but listed for ${place}` : `Listed for ${where}${country}`
		};
	}
	if (!inReach) return { key: 'location', fit: LOCATION_FIT.abroad, note: `In ${where}` };

	if (
		office?.lat != null &&
		office.lon != null &&
		reach.circleOnly.includes(office.country ?? '')
	) {
		const at = [office.lat, office.lon] as const;
		const distances = reach.circles.map((c) => ({
			km: distanceKm(at, [c.lat, c.lon]),
			radiusKm: c.radiusKm
		}));
		if (distances.every((d) => d.km > d.radiusKm)) {
			const nearest = Math.round(Math.min(...distances.map((d) => d.km)));
			return {
				key: 'location',
				fit: LOCATION_FIT.tooFar,
				note: `${where}, about ${nearest} km away`
			};
		}
	}
	return { key: 'location', fit: 1, note: title.text };
}
