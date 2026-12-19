/**
 * Provider vocabularies to ours. Every function returns null when it cannot
 * say, never a guess: a null filters as "unknown", a wrong value filters as
 * wrong, and the extraction prompt fills the gaps on promotion anyway.
 */
import type { EmploymentType, ExperienceLevel, HoursCommitment, WorkLocation } from './types.js';

const norm = (s: string | null | undefined) =>
	(s ?? '')
		.toLowerCase()
		.replace(/[\s_-]+/g, ' ')
		.trim();

/**
 * Recruitee `fulltime_permanent` / `parttime_fixed_term` / `internship` /
 * `freelance`, Ashby `FullTime` / `Intern` / `Contract` / `Temporary`, Lever's
 * free-text commitment (`Permanent`, `Short Term`, `Full-time`).
 */
export function employmentTypeFrom(s: string | null | undefined): EmploymentType | null {
	const v = norm(s);
	if (!v) return null;
	if (/\b(intern|internship|traineeship|trainee|student)\b/.test(v)) return 'internship';
	if (/\b(fixed term|temporary|temp|short term|seasonal)\b/.test(v)) return 'temporary';
	if (/\b(contract|contractor|freelance|freelancer|consultant)\b/.test(v)) return 'contract';
	if (/\b(permanent|full time|fulltime|part time|parttime|regular|employee)\b/.test(v))
		return 'permanent';
	return null;
}

export function hoursCommitmentFrom(s: string | null | undefined): HoursCommitment | null {
	const v = norm(s);
	if (/\b(full ?time|fulltime)\b/.test(v)) return 'fulltime';
	if (/\b(part ?time|parttime)\b/.test(v)) return 'parttime';
	return null;
}

/**
 * From a provider's own label (`Hybrid`, `onsite`, `OnSite`, `remote`).
 * `Non-Remote` and `Not remote` say what the job is not, which is no answer.
 */
export function workLocationFrom(s: string | null | undefined): WorkLocation | null {
	const v = norm(s);
	if (!v) return null;
	if (/\b(non|not|no) remote\b/.test(v)) return null;
	if (v.includes('remote')) return 'remote';
	if (v.includes('hybrid')) return 'hybrid';
	if (/\bon ?site\b/.test(v) || v === 'office' || v === 'in office') return 'onsite';
	return null;
}

/** Recruitee's three booleans; hybrid beats on-site when both are set. */
export function workLocationFromFlags(flags: {
	remote?: boolean | null;
	hybrid?: boolean | null;
	onSite?: boolean | null;
}): WorkLocation | null {
	if (flags.remote) return 'remote';
	if (flags.hybrid) return 'hybrid';
	if (flags.onSite) return 'onsite';
	return null;
}

/** Recruitee `experience_code`: student_school, student_college, entry_level, mid_level, experienced, manager, and the rest by word. */
export function experienceLevelFrom(s: string | null | undefined): ExperienceLevel | null {
	const v = norm(s);
	if (!v) return null;
	if (/\b(student|entry|junior|graduate|intern)\b/.test(v)) return 'entry';
	if (/\b(executive|director|vp|vice president|c level|chief|head)\b/.test(v)) return 'executive';
	if (/\b(manager|lead|principal|staff)\b/.test(v)) return 'lead';
	if (/\b(senior|experienced|expert)\b/.test(v)) return 'senior';
	if (/\b(mid|intermediate|medior)\b/.test(v)) return 'mid';
	return null;
}

/** `"4291.63"` → 4292; anything unparseable → null. */
export function toInt(x: unknown): number | null {
	if (x === null || x === undefined || x === '') return null;
	const n = typeof x === 'number' ? x : Number(String(x).replace(/[^0-9.-]/g, ''));
	return Number.isFinite(n) ? Math.round(n) : null;
}

export function toDate(x: unknown): Date | null {
	if (x === null || x === undefined || x === '') return null;
	const d =
		typeof x === 'number'
			? new Date(x)
			: new Date(String(x).replace(' UTC', 'Z').replace(' ', 'T'));
	return Number.isNaN(d.getTime()) ? null : d;
}

export function clip(s: string | null | undefined, max: number): string | null {
	if (!s) return null;
	return s.length > max ? s.slice(0, max) : s;
}

const COUNTRY_NAMES: Record<string, string> = {
	'united states': 'US',
	'united states of america': 'US',
	usa: 'US',
	'u.s.': 'US',
	canada: 'CA',
	'united kingdom': 'GB',
	uk: 'GB',
	'great britain': 'GB',
	england: 'GB',
	scotland: 'GB',
	ireland: 'IE',
	netherlands: 'NL',
	'the netherlands': 'NL',
	nederland: 'NL',
	holland: 'NL',
	belgium: 'BE',
	belgië: 'BE',
	germany: 'DE',
	deutschland: 'DE',
	france: 'FR',
	spain: 'ES',
	españa: 'ES',
	portugal: 'PT',
	italy: 'IT',
	italia: 'IT',
	switzerland: 'CH',
	austria: 'AT',
	österreich: 'AT',
	denmark: 'DK',
	sweden: 'SE',
	norway: 'NO',
	finland: 'FI',
	poland: 'PL',
	polska: 'PL',
	'czech republic': 'CZ',
	czechia: 'CZ',
	hungary: 'HU',
	romania: 'RO',
	greece: 'GR',
	estonia: 'EE',
	latvia: 'LV',
	lithuania: 'LT',
	luxembourg: 'LU',
	ukraine: 'UA',
	turkey: 'TR',
	türkiye: 'TR',
	israel: 'IL',
	'united arab emirates': 'AE',
	uae: 'AE',
	'saudi arabia': 'SA',
	india: 'IN',
	singapore: 'SG',
	japan: 'JP',
	'south korea': 'KR',
	korea: 'KR',
	china: 'CN',
	'hong kong': 'HK',
	taiwan: 'TW',
	australia: 'AU',
	'new zealand': 'NZ',
	brazil: 'BR',
	brasil: 'BR',
	mexico: 'MX',
	méxico: 'MX',
	argentina: 'AR',
	colombia: 'CO',
	chile: 'CL',
	'south africa': 'ZA',
	nigeria: 'NG',
	kenya: 'KE',
	egypt: 'EG',
	philippines: 'PH',
	indonesia: 'ID',
	vietnam: 'VN',
	thailand: 'TH',
	malaysia: 'MY',
	pakistan: 'PK'
};

/** Every code the name table maps to, plus a few that appear as bare codes in postings. */
export const KNOWN_COUNTRY_CODES: ReadonlySet<string> = new Set([
	...Object.values(COUNTRY_NAMES),
	'IS',
	'BG',
	'SK',
	'SI',
	'HR',
	'RS',
	'QA',
	'MA',
	'TN',
	'PE',
	'UY',
	'CR',
	'CY',
	'MT'
]);

/** An ISO alpha-2 code as is, a common country name to its code, else null. */
export function countryCodeFrom(s: string | null | undefined): string | null {
	if (!s) return null;
	const t = s.trim();
	// "UK" is the runtime's retired code for GB, and Ashby writes it.
	if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase() === 'UK' ? 'GB' : t.toUpperCase();
	return COUNTRY_NAMES[t.toLowerCase()] ?? null;
}

/** Drop the big text fields from a payload before it goes into `raw`. */
export function withoutText<T extends Record<string, unknown>>(
	obj: T,
	keys: readonly string[]
): Partial<T> {
	const out: Record<string, unknown> = { ...obj };
	for (const k of keys) delete out[k];
	return out as Partial<T>;
}
