/**
 * A country from a posting's free-text location. Greenhouse has no country
 * field and its `offices[].location` is null almost everywhere, so 98% of its
 * postings came out of the first sweep with no country; the text has it
 * ("Dublin", "San Francisco, CA", "Remote - Netherlands", "London, UK").
 *
 * Resolution order per comma / slash / dash separated part: a country name
 * or code, a US state (name or abbreviation), a Canadian province, a UK
 * nation, then a city from the table below. Null when nothing matches; a
 * wrong country filters wrong, a null filters as unknown, and the extraction
 * prompt still sees the text on promotion.
 */
import { REGIONS } from '#lib/data/regions.ts';
import { countryCodeFrom, KNOWN_COUNTRY_CODES } from './normalize.js';

const US_STATES = new Set(
	`AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC
	alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada new.hampshire new.jersey new.mexico new.york north.carolina north.dakota ohio oklahoma oregon pennsylvania rhode.island south.carolina south.dakota tennessee texas utah vermont virginia washington west.virginia wisconsin wyoming district.of.columbia`
		.split(/\s+/)
		.map((s) => s.replace(/\./g, ' ').toLowerCase())
);

// Two-letter province codes only where no country shares them (NL is the
// Netherlands before it is Newfoundland, PE Peru, NB and NS are left out).
const CA_PROVINCES = new Set(
	'ab bc mb nt nu on qc sk yt alberta british.columbia manitoba ontario quebec québec saskatchewan nova.scotia'
		.split(/\s+/)
		.map((s) => s.replace(/\./g, ' ').toLowerCase())
);

const UK_NATIONS = new Set([
	'england',
	'scotland',
	'wales',
	'northern ireland',
	'united kingdom',
	'uk'
]);

/** Cities that recur in tech postings, lower case, to ISO alpha-2. */
const CITIES: Record<string, string> = {
	// US
	'san francisco': 'US',
	sf: 'US',
	'new york': 'US',
	'new york city': 'US',
	nyc: 'US',
	brooklyn: 'US',
	'los angeles': 'US',
	'san diego': 'US',
	'san jose': 'US',
	seattle: 'US',
	bellevue: 'US',
	portland: 'US',
	austin: 'US',
	dallas: 'US',
	houston: 'US',
	denver: 'US',
	boulder: 'US',
	chicago: 'US',
	boston: 'US',
	cambridge: 'US',
	atlanta: 'US',
	miami: 'US',
	tampa: 'US',
	orlando: 'US',
	phoenix: 'US',
	scottsdale: 'US',
	'salt lake city': 'US',
	'las vegas': 'US',
	minneapolis: 'US',
	detroit: 'US',
	pittsburgh: 'US',
	philadelphia: 'US',
	'washington dc': 'US',
	washington: 'US',
	arlington: 'US',
	raleigh: 'US',
	durham: 'US',
	charlotte: 'US',
	nashville: 'US',
	columbus: 'US',
	cincinnati: 'US',
	cleveland: 'US',
	indianapolis: 'US',
	'kansas city': 'US',
	'st. louis': 'US',
	baltimore: 'US',
	'palo alto': 'US',
	'mountain view': 'US',
	'menlo park': 'US',
	'redwood city': 'US',
	sunnyvale: 'US',
	'santa clara': 'US',
	oakland: 'US',
	berkeley: 'US',
	irvine: 'US',
	'santa monica': 'US',
	pasadena: 'US',
	sacramento: 'US',
	honolulu: 'US',
	'ann arbor': 'US',
	madison: 'US',
	'new orleans': 'US',
	'san antonio': 'US',
	boise: 'US',
	reno: 'US',
	// Canada
	toronto: 'CA',
	vancouver: 'CA',
	montreal: 'CA',
	montréal: 'CA',
	ottawa: 'CA',
	calgary: 'CA',
	edmonton: 'CA',
	waterloo: 'CA',
	kitchener: 'CA',
	halifax: 'CA',
	winnipeg: 'CA',
	'quebec city': 'CA',
	// UK + Ireland
	london: 'GB',
	manchester: 'GB',
	birmingham: 'GB',
	edinburgh: 'GB',
	glasgow: 'GB',
	bristol: 'GB',
	leeds: 'GB',
	liverpool: 'GB',
	belfast: 'GB',
	oxford: 'GB',
	reading: 'GB',
	brighton: 'GB',
	cardiff: 'GB',
	dublin: 'IE',
	cork: 'IE',
	galway: 'IE',
	limerick: 'IE',
	// Netherlands + Belgium + Luxembourg
	amsterdam: 'NL',
	rotterdam: 'NL',
	utrecht: 'NL',
	'the hague': 'NL',
	'den haag': 'NL',
	eindhoven: 'NL',
	groningen: 'NL',
	delft: 'NL',
	leiden: 'NL',
	haarlem: 'NL',
	nijmegen: 'NL',
	arnhem: 'NL',
	tilburg: 'NL',
	breda: 'NL',
	amersfoort: 'NL',
	zwolle: 'NL',
	maastricht: 'NL',
	enschede: 'NL',
	hilversum: 'NL',
	brussels: 'BE',
	bruxelles: 'BE',
	brussel: 'BE',
	antwerp: 'BE',
	antwerpen: 'BE',
	ghent: 'BE',
	gent: 'BE',
	leuven: 'BE',
	liège: 'BE',
	luxembourg: 'LU',
	// Germany, Austria, Switzerland
	berlin: 'DE',
	munich: 'DE',
	münchen: 'DE',
	hamburg: 'DE',
	frankfurt: 'DE',
	'frankfurt am main': 'DE',
	cologne: 'DE',
	köln: 'DE',
	düsseldorf: 'DE',
	dusseldorf: 'DE',
	stuttgart: 'DE',
	leipzig: 'DE',
	hannover: 'DE',
	nuremberg: 'DE',
	nürnberg: 'DE',
	dresden: 'DE',
	karlsruhe: 'DE',
	heidelberg: 'DE',
	bonn: 'DE',
	essen: 'DE',
	dortmund: 'DE',
	mannheim: 'DE',
	bremen: 'DE',
	vienna: 'AT',
	wien: 'AT',
	graz: 'AT',
	linz: 'AT',
	salzburg: 'AT',
	zurich: 'CH',
	zürich: 'CH',
	geneva: 'CH',
	genève: 'CH',
	basel: 'CH',
	bern: 'CH',
	lausanne: 'CH',
	zug: 'CH',
	// France, Spain, Portugal, Italy
	paris: 'FR',
	lyon: 'FR',
	marseille: 'FR',
	toulouse: 'FR',
	bordeaux: 'FR',
	nantes: 'FR',
	lille: 'FR',
	nice: 'FR',
	grenoble: 'FR',
	montpellier: 'FR',
	strasbourg: 'FR',
	rennes: 'FR',
	'sophia antipolis': 'FR',
	madrid: 'ES',
	barcelona: 'ES',
	valencia: 'ES',
	valència: 'ES',
	seville: 'ES',
	sevilla: 'ES',
	málaga: 'ES',
	malaga: 'ES',
	bilbao: 'ES',
	lisbon: 'PT',
	lisboa: 'PT',
	porto: 'PT',
	braga: 'PT',
	milan: 'IT',
	milano: 'IT',
	rome: 'IT',
	roma: 'IT',
	turin: 'IT',
	torino: 'IT',
	bologna: 'IT',
	florence: 'IT',
	firenze: 'IT',
	naples: 'IT',
	// Nordics + Baltics
	stockholm: 'SE',
	gothenburg: 'SE',
	göteborg: 'SE',
	malmö: 'SE',
	malmo: 'SE',
	copenhagen: 'DK',
	københavn: 'DK',
	aarhus: 'DK',
	oslo: 'NO',
	bergen: 'NO',
	trondheim: 'NO',
	helsinki: 'FI',
	espoo: 'FI',
	tampere: 'FI',
	tallinn: 'EE',
	riga: 'LV',
	vilnius: 'LT',
	reykjavik: 'IS',
	// Central + Eastern Europe
	warsaw: 'PL',
	warszawa: 'PL',
	krakow: 'PL',
	kraków: 'PL',
	wroclaw: 'PL',
	wrocław: 'PL',
	gdansk: 'PL',
	gdańsk: 'PL',
	poznan: 'PL',
	poznań: 'PL',
	lodz: 'PL',
	łódź: 'PL',
	prague: 'CZ',
	praha: 'CZ',
	brno: 'CZ',
	budapest: 'HU',
	bucharest: 'RO',
	bucurești: 'RO',
	'cluj-napoca': 'RO',
	cluj: 'RO',
	sofia: 'BG',
	bratislava: 'SK',
	ljubljana: 'SI',
	zagreb: 'HR',
	belgrade: 'RS',
	athens: 'GR',
	kyiv: 'UA',
	kiev: 'UA',
	lviv: 'UA',
	istanbul: 'TR',
	ankara: 'TR',
	// Middle East + Africa
	'tel aviv': 'IL',
	'tel aviv-yafo': 'IL',
	jerusalem: 'IL',
	haifa: 'IL',
	dubai: 'AE',
	'abu dhabi': 'AE',
	riyadh: 'SA',
	doha: 'QA',
	cairo: 'EG',
	lagos: 'NG',
	nairobi: 'KE',
	'cape town': 'ZA',
	johannesburg: 'ZA',
	casablanca: 'MA',
	tunis: 'TN',
	// Asia Pacific
	singapore: 'SG',
	tokyo: 'JP',
	osaka: 'JP',
	seoul: 'KR',
	'hong kong': 'HK',
	taipei: 'TW',
	shanghai: 'CN',
	beijing: 'CN',
	shenzhen: 'CN',
	bangalore: 'IN',
	bengaluru: 'IN',
	hyderabad: 'IN',
	pune: 'IN',
	mumbai: 'IN',
	chennai: 'IN',
	gurgaon: 'IN',
	gurugram: 'IN',
	noida: 'IN',
	'new delhi': 'IN',
	delhi: 'IN',
	kolkata: 'IN',
	jakarta: 'ID',
	'kuala lumpur': 'MY',
	bangkok: 'TH',
	manila: 'PH',
	'ho chi minh city': 'VN',
	hanoi: 'VN',
	sydney: 'AU',
	melbourne: 'AU',
	brisbane: 'AU',
	perth: 'AU',
	adelaide: 'AU',
	canberra: 'AU',
	auckland: 'NZ',
	wellington: 'NZ',
	// Latin America
	'são paulo': 'BR',
	'sao paulo': 'BR',
	'rio de janeiro': 'BR',
	florianópolis: 'BR',
	florianopolis: 'BR',
	curitiba: 'BR',
	'belo horizonte': 'BR',
	'mexico city': 'MX',
	'ciudad de méxico': 'MX',
	cdmx: 'MX',
	guadalajara: 'MX',
	monterrey: 'MX',
	'buenos aires': 'AR',
	bogotá: 'CO',
	bogota: 'CO',
	medellín: 'CO',
	medellin: 'CO',
	santiago: 'CL',
	lima: 'PE',
	montevideo: 'UY',
	'san josé': 'CR',
	'san jose, costa rica': 'CR'
};

const clean = (s: string) =>
	s
		.toLowerCase()
		.replace(/\(.*?\)/g, ' ')
		.replace(
			/\b(remote|hybrid|on-?site|office|hq|headquarters|metro|area|greater|region|or)\b/g,
			' '
		)
		.replace(/\s+/g, ' ')
		.trim();

/**
 * The country of one comma- or dash-separated part of a location: a two-letter
 * part is a US state before it is a country ("DE" is Delaware).
 */
export function partToCountry(part: string): string | null {
	const p = clean(part);
	if (!p) return null;
	if (p.length === 2) {
		// A two-letter part after a city is a US state far more often than a
		// country: "CA" is California, "IN" Indiana, "DE" Delaware. Then a
		// Canadian province, then a country code we know ("Amsterdam, NL").
		const up = p.toUpperCase();
		if (US_STATES.has(p)) return 'US';
		if (CA_PROVINCES.has(p)) return 'CA';
		return KNOWN_COUNTRY_CODES.has(up) ? up : null;
	}
	const country = countryCodeFrom(p);
	if (country) return country;
	if (US_STATES.has(p)) return 'US';
	if (CA_PROVINCES.has(p)) return 'CA';
	if (UK_NATIONS.has(p)) return 'GB';
	return CITIES[p] ?? null;
}

/**
 * The country of a free-text location, or null. Later parts win over earlier
 * ones ("San Francisco, CA" and "London, UK" end with the decider), so the
 * parts are tried from the right.
 */
export function countryFromLocation(text: string | null | undefined): string | null {
	if (!text) return null;
	const whole = clean(text);
	if (!whole) return null;
	const direct = countryCodeFrom(whole);
	if (direct && (whole.length > 2 || KNOWN_COUNTRY_CODES.has(direct))) return direct;
	const parts = text
		.split(/[,;/|–—-]+|\s+\bor\b\s+/)
		.map((p) => p.trim())
		.filter(Boolean);
	for (let i = parts.length - 1; i >= 0; i--) {
		const c = partToCountry(parts[i]);
		if (c) return c;
	}
	if (CITIES[whole]) return CITIES[whole];
	return null;
}

/** The first country any of the texts names. */
export function countryFromLocations(...texts: (string | null | undefined)[]): string | null {
	for (const t of texts) {
		const c = countryFromLocation(t);
		if (c) return c;
	}
	return null;
}

// ------------------------------------------------------------------- places

/**
 * Region words a remote job is fenced to, as the countries each takes in: a
 * region's name and its aliases from the one list the place picker loads
 * (oss `src/lib/data/regions.ts`). "Europe" and "EMEA" take in the
 * Netherlands; "LATAM" and "AMER" do not.
 */
export const REGION_CODES: ReadonlyMap<string, string[]> = new Map(
	REGIONS.flatMap((r) => [r.name.toLowerCase(), ...r.aliases].map((word) => [word, r.countries]))
);

/** Words that open a remote job to everyone: "Remote, Global", "Worldwide". */
export const ANYWHERE = new Set(['global', 'worldwide', 'world wide', 'anywhere']);

/**
 * One of them among the words of a text. "Anywhere in France, Belgium, Spain" is those
 * three, and "Anywhere in the World" is anywhere.
 */
const SAYS_ANYWHERE = new RegExp(
	`(?:^| )(?:${[...ANYWHERE].join('|')})(?= |$)(?! in(?= |$)(?! (?:the )?world(?: |$)))`
);

/** Country spellings the runtime's names leave out, and the short ones. */
export const COUNTRY_WORDS: Record<string, string> = {
	usa: 'US',
	'u.s': 'US',
	'u.s.a': 'US',
	us: 'US',
	uk: 'GB',
	'united states of america': 'US',
	'great britain': 'GB',
	britain: 'GB',
	'republic of ireland': 'IE',
	uae: 'AE',
	'u.a.e': 'AE',
	holland: 'NL',
	nederland: 'NL',
	deutschland: 'DE'
};

/**
 * Codes the runtime still names that are no country's today, or name a
 * country another code holds: "Serbia" is CS as well as RS, "United Kingdom"
 * UK as well as GB, "Vietnam" VD as well as VN.
 */
const RETIRED_CODES = new Set(
	'AN BU CS DD DY EU EZ FX HV NH NT QO RH SU TP UK UN VD XA XB YD YU ZR ZZ'.split(' ')
);

/**
 * A country's name in some language that is also a place it is not: "Granada"
 * is Spanish for Grenada, "Norfolk" ("VA - Norfolk") Norfolk Island.
 */
const NAME_CLASHES = new Set(['granada', 'norfolk']);

/**
 * Every country's name, from the runtime's own region names, in English and
 * the languages the corpus's European boards write in ("Nederland",
 * "Belgique", "Verenigde Arabische Emiraten"). English wins a clash.
 */
export const COUNTRY_NAMES: ReadonlyMap<string, string> = (() => {
	const out = new Map<string, string>();
	for (const lang of ['en', 'nl', 'de', 'fr', 'es', 'pt', 'it']) {
		const names = new Intl.DisplayNames([lang], { type: 'region' });
		for (let a = 65; a <= 90; a++) {
			for (let b = 65; b <= 90; b++) {
				const code = String.fromCharCode(a, b);
				if (RETIRED_CODES.has(code)) continue;
				const name = names.of(code)?.toLowerCase();
				if (!name || name === code.toLowerCase() || NAME_CLASHES.has(name)) continue;
				if (!out.has(name)) out.set(name, code);
			}
		}
	}
	return out;
})();

/** What a location names. `countries` are named outright, in order; `regions` the countries of a region it names. */
export interface Places {
	countries: string[];
	regions: string[];
	/** It says the job is open anywhere: "Remote, Global", "Worldwide". */
	anywhere: boolean;
}

type Kind = 'country' | 'region' | 'state' | 'city';
interface Part {
	kind: Kind;
	codes: string[];
}

/** Words that say how or where in general, not which place: "Remote in the US", "Paris Office". */
const FILLER =
	/\b(remote|hybrid|on-?site|in-?office|office|offices|hq|headquarters|metro|greater|bay area|area|region|based|only|first|friendly|location|locations|multiple|in|the|of|or|and|from|within|across|any|time ?zones?)\b/gi;

/** Separators between places listed in one location: "USA or Canada", "Remote (Canada)", "A | B". */
const ITEM_SPLIT = /[;|•()[\]{}]+|\s+(?:or|&|\+)\s+/i;
/**
 * Separators between the parts of one place, smallest first: "Austin, TX,
 * USA", "DE-Munich", "NZ: Wellington", "United States -Remote". Every dash, as
 * `countryFromLocation` splits: "Cluj-Napoca" is read as two parts.
 */
const PART_SPLIT = /[,:/>–—-]+/;

const TWO_CAPS = /^[A-Z]{2}$/;

/**
 * One part as a place: null when it names nothing known, undefined when it is
 * only a filler ("Remote"). A US state comes before a country of the same name
 * ("Atlanta, Georgia"), two capitals are a US state, then a province, then a
 * country code, as the sweep has always read them ("Wilmington, DE"). A part
 * the whole of which names nothing may end in a code ("Louisiana US",
 * "Holland MI 49423") or hold countries and regions ("Anywhere in Europe and
 * South America"); a city or state inside it is not read, so "New South
 * Wales" is not Wales and "Utica-Rome" not Italy.
 */
function readPart(raw: string, afterAPlace = false): Part[] | null | undefined {
	const bare = raw
		.replace(/\b\d[\d.\s-]*\b/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!bare) return undefined;
	if (TWO_CAPS.test(bare)) return one(codePart(bare));
	// "Longmont, Co", "Lagrange, Ga": a state after a city, not "In-Office".
	if (afterAPlace && /^[A-Z][a-z]$/.test(bare) && US_STATES.has(bare.toLowerCase())) {
		return [{ kind: 'state', codes: ['US'] }];
	}
	const asIs = namedPart(bare.toLowerCase().replace(/\.+$/, ''), bare);
	if (asIs) return [asIs];
	const kept = bare.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
	if (!kept) return undefined;
	const whole = namedPart(kept.toLowerCase().replace(/\.+$/, ''), kept);
	if (whole) return [whole];
	const words = kept.split(' ');
	const last = words[words.length - 1];
	if (TWO_CAPS.test(last)) return one(codePart(last));
	const found: Part[] = [];
	for (let i = 0; i < words.length;) {
		let used = 1;
		for (let n = Math.min(4, words.length - i); n >= 1; n--) {
			const run = words.slice(i, i + n).join(' ');
			const lower = run.toLowerCase();
			if (NOT_IN_A_RUN.has(lower)) continue;
			const named = namedPart(lower, run);
			if (named && (named.kind === 'country' || named.kind === 'region')) {
				found.push(named);
				used = n;
				break;
			}
		}
		i += used;
	}
	return found.length ? found : null;
}

const one = (part: Part | null) => (part ? [part] : null);

/** Country words that are also places inside a longer name: "New Holland Road", "Central Jersey". */
const NOT_IN_A_RUN = new Set(['holland', 'jersey', 'georgia']);

function codePart(code: string): Part | null {
	if (code === 'UK') return { kind: 'country', codes: ['GB'] };
	const region = REGION_CODES.get(code.toLowerCase());
	if (region) return { kind: 'region', codes: region };
	if (US_STATES.has(code.toLowerCase())) return { kind: 'state', codes: ['US'] };
	if (CA_PROVINCES.has(code.toLowerCase())) return { kind: 'state', codes: ['CA'] };
	return KNOWN_COUNTRY_CODES.has(code) ? { kind: 'country', codes: [code] } : null;
}

/** A whole lower-case run as a place; `orig` keeps its case for the short words. */
function namedPart(p: string, orig: string): Part | null {
	const region = REGION_CODES.get(p);
	if (region && (p.length > 2 || orig === orig.toUpperCase()))
		return { kind: 'region', codes: region };
	if (p.length > 2 && US_STATES.has(p)) return { kind: 'state', codes: ['US'] };
	const word = COUNTRY_WORDS[p];
	if (word && (p.length > 3 || orig === orig.toUpperCase()))
		return { kind: 'country', codes: [word] };
	const named = p.length > 3 ? (COUNTRY_NAMES.get(p) ?? countryCodeFrom(p)) : null;
	if (named) return { kind: 'country', codes: [named] };
	if (CA_PROVINCES.has(p) && p.length > 2) return { kind: 'state', codes: ['CA'] };
	if (UK_NATIONS.has(p) && p.length > 2) return { kind: 'state', codes: ['GB'] };
	const city = CITIES[p];
	return city ? { kind: 'city', codes: [city] } : null;
}

/**
 * The countries of one place: a list every part of which is a country or a
 * region is all of them ("Bulgaria, Canada, Ireland", but not "Arlon,
 * Luxembourg, Belgique"); otherwise the last part that names a place
 * decides, as `countryFromLocation` reads it ("London, Ontario" is Canada,
 * "Melbourne, FL" the US). A leading code before a city of its own country
 * is that country ("DE-Munich", "CA - Toronto", "US-CA-Dublin").
 */
function readItem(item: string, typed: string | null): Part[] {
	// A part that is only a filler ("Remote" of "UNITED STATES - Remote, EMEA -
	// Remote") is no part; one that names nothing known is ("Arlon").
	const read = item
		.split(PART_SPLIT)
		.map((raw) => raw.trim())
		.flatMap((raw, i): { raw: string; part: Part | null }[] => {
			const parts = readPart(raw, i > 0);
			if (parts === undefined) return [];
			return parts ? parts.map((part) => ({ raw, part })) : [{ raw, part: null }];
		});
	// A code that is a US state and a country is the country when a city of
	// that country or the typed country says so ("Bangalore, IN", "DE-Munich",
	// "Darmstadt, DE" at a German address).
	const cities = new Set(read.filter((r) => r.part?.kind === 'city').map((r) => r.part!.codes[0]));
	const parts = read.map(({ raw, part }) =>
		part?.kind === 'state' &&
		TWO_CAPS.test(raw) &&
		KNOWN_COUNTRY_CODES.has(raw) &&
		(cities.has(raw) || typed === raw)
			? { kind: 'country' as const, codes: [raw] }
			: (part ?? null)
	);
	const found = parts.filter((p): p is Part => !!p);
	if (!found.length) return [];
	if (parts.every((p) => p && (p.kind === 'country' || p.kind === 'region'))) return found;
	// A region is read beside the place ("Novi Sad, Serbia, EMEA").
	const regions = found.filter((p) => p.kind === 'region');
	const places = found.filter((p) => p.kind !== 'region');
	if (!places.length) return regions;
	// A leading country code is the country of the place ("US-CA-Dublin").
	const lead = read[0].raw;
	if (read.length > 1 && parts[0]?.kind === 'country' && TWO_CAPS.test(lead)) {
		return [parts[0], ...regions];
	}
	return [places[places.length - 1], ...regions];
}

/**
 * What a free-text location names, read the way the sweep reads a place
 * (`countryFromLocation`) but whole: what is in brackets ("Remote (Canada)"),
 * every place of a list ("Remote - USA or Canada"), "UK", every country name
 * the runtime knows in the corpus's languages ("Bulgaria", "Republic of
 * Ireland", "Nederland"), and regions as their countries ("Latam (Remote)",
 * "AMER - Remote", "Remote EMEA"). `typed` is the provider's own country for
 * the place, which decides a code that is also a US state ("Darmstadt, DE").
 *
 * Reading every run of words instead put the wrong country on 6 in 10 of the
 * postings it changed (2026-11-13): "Atlanta, Georgia" in Georgia, "Sydney,
 * New South Wales" in Wales, "Holland, MI" in the Netherlands.
 */
export function locationPlaces(
	text: string | null | undefined,
	typed: string | null = null
): Places {
	const countries = new Set<string>();
	const regions = new Set<string>();
	let anywhere = false;
	for (const item of (text ?? '').split(ITEM_SPLIT)) {
		if (SAYS_ANYWHERE.test(item.toLowerCase().replace(/[^\p{L}]+/gu, ' '))) anywhere = true;
		for (const part of readItem(item, typed)) {
			for (const c of part.codes) (part.kind === 'region' ? regions : countries).add(c);
		}
	}
	return { countries: [...countries], regions: [...regions], anywhere };
}

/**
 * A posting's `countryCode` and `countryCodes` from its typed country and its
 * location texts: the typed one first, then every country the texts name.
 * A region the texts name is not in them: it would admit "Remote - Europe" to
 * a feed task filtered to the Netherlands, which was decided against (2026-11-13,
 * planning/CORPUS-MATCHING.md). Those go into `postingRegions` instead.
 */
export function postingPlaces(
	typed: string | null,
	texts: Array<string | null | undefined>
): { countryCode: string | null; countryCodes: string[] } {
	const named: string[] = typed ? [typed] : [];
	for (const text of texts) named.push(...locationPlaces(text, typed).countries);
	const countryCodes = [...new Set(named)];
	return { countryCode: countryCodes[0] ?? null, countryCodes };
}

/**
 * The countries of every region a posting's location texts name ("Remote -
 * EMEA", "Europe (remote)"), for `ats_postings.region_countries`: a column of
 * its own beside `country_codes` (2026-11-13), so a region is not an
 * office, and each reader decides whether it counts. The feed filter and
 * stage 1 count it for remote and unstated postings only (2026-11-15).
 */
export function postingRegions(
	typed: string | null,
	texts: Array<string | null | undefined>
): string[] {
	const out = new Set<string>();
	for (const text of new Set(texts)) {
		for (const c of locationPlaces(text, typed).regions) out.add(c);
	}
	return [...out].sort();
}
