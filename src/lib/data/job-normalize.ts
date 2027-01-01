/**
 * Taxonomy normalization for job fields.
 *
 * Maps raw LLM-extracted strings (work arrangement, job type, experience level)
 * onto the canonical taxonomy values used for storage and matching. Shared by
 * the scraper's `upsertJob` and the manual application-create path so both
 * produce identically-normalized `work_location` / `job_types` /
 * `experience_levels` fields.
 */

import {
	buildNormalizeMap,
	EXPERIENCE_LEVELS,
	getPatterns,
	JOB_TYPES,
	type TaxonomyCategory,
	WORK_LOCATIONS
} from './job-taxonomy.js';

/**
 * Build a normalizer for a taxonomy category.
 * Handles alias matching, pattern matching, and comma-separated composites.
 */
function buildNormalizer(category: TaxonomyCategory) {
	const normMap = buildNormalizeMap(category);
	const patterns = getPatterns(category);

	/**
	 * Normalize a single raw value to its canonical form.
	 * Returns null if no match found.
	 */
	function normalizeOne(raw: string): string | null {
		const lower = raw.toLowerCase().trim();
		if (!lower) return null;
		const canonical = normMap.get(lower);
		if (canonical) return canonical;
		for (const p of patterns) {
			if (p.mode === 'includes' && lower.includes(p.pattern)) return p.canonical;
			if (p.mode === 'startsWith' && lower.startsWith(p.pattern)) return p.canonical;
		}
		return null;
	}

	/**
	 * Normalize a raw value, splitting comma-separated composites.
	 * Returns deduplicated canonical values, or null if none matched.
	 */
	return function normalize(raw: string | null): string[] | null {
		if (!raw) return null;
		// Split comma-separated values (e.g. "On-site, Hybrid, Remote")
		const parts = raw.includes(',') ? raw.split(',') : [raw];
		const results = new Set<string>();
		for (const part of parts) {
			const canonical = normalizeOne(part.trim());
			if (canonical) results.add(canonical);
		}
		return results.size > 0 ? [...results] : null;
	};
}

export const normalizeWorkLocation = buildNormalizer(WORK_LOCATIONS);

/** A place with how the work is done behind it: "Berlin, Germany (Hybrid)", "Toronto - Hybrid". */
const PLACE_THEN_ARRANGEMENT =
	/^([^|;]+?)\s*(?:[([]|[,–—-]\s)\s*(?:hybride?|on-?site|remote)\b[^|;]*$/i;
/** How a Dutch job board writes it: "Hybride werken in Amsterdam". */
const HYBRID_IN_A_PLACE = /^hybride? (?:werken|work) in (.+)$/i;

/**
 * The place a location names, or null when it only says how the work is done
 * ("Remote", "Hybrid"). A place with that behind it keeps the place: LinkedIn
 * writes "Berlin, Germany (Hybrid)", and until 2027-01-01 a job written that
 * way was stored without a location.
 */
export function placeOfLocation(location: string | null | undefined): string | null {
	const text = location?.trim();
	if (!text) return null;
	if (!normalizeWorkLocation(text)) return text;
	const place = (PLACE_THEN_ARRANGEMENT.exec(text) ?? HYBRID_IN_A_PLACE.exec(text))?.[1].trim();
	return place && !normalizeWorkLocation(place) ? place : null;
}

/** The place in a location that used to be stored as none, for `backfill-office-location.ts`. */
export function droppedPlace(location: string | null): string | null {
	return normalizeWorkLocation(location) ? placeOfLocation(location) : null;
}

export const normalizeJobType = buildNormalizer(JOB_TYPES);
const _normalizeExpLevel = buildNormalizer(EXPERIENCE_LEVELS);

/**
 * Normalize an array of experience level values.
 * Each element is normalized individually; unknowns are dropped.
 */
export function normalizeExperienceLevels(levels: string[] | null): string[] | null {
	if (!levels?.length) return null;
	const results = new Set<string>();
	for (const level of levels) {
		const normalized = _normalizeExpLevel(level);
		if (normalized) normalized.forEach((v) => results.add(v));
	}
	return results.size > 0 ? [...results] : null;
}

/** Words that name a level in a job title, less the uses that name something else. */
const TITLE_LEVELS: [level: string, pattern: RegExp][] = [
	['senior', /\b(?:senior|sr)\b(?![ -]+(?:living|care|citizens?|housing|home)\b)/i],
	[
		'lead',
		/\blead\b(?![ -]+(?:gen|generation|generator|qualification|nurturing|development rep(?:resentative)?)\b)/i
	]
];
const SENIOR_OR_ABOVE = new Set([
	'mid_senior',
	'senior',
	'lead',
	'principal',
	'staff',
	'director',
	'executive'
]);
const BELOW_MID = new Set(['internship', 'entry', 'junior']);

/**
 * The levels of a posting, with "Senior" or "Lead" in its title put above what
 * the model read from the years asked.
 *
 * A site that states the years in a field of its own ("Experience: 3+ years")
 * had "Senior Engineer" read as mid, which hides the job from anyone looking
 * for senior work. Telling the model that the title wins did not change its
 * answers (tried on 38 stored postings, 2026-12-28), so it is decided here.
 *
 * Levels that already reach senior are left alone. So are the ones below mid:
 * the word is about somebody else then ("Trainee Team Lead Support",
 * "Internship, Senior Management Office"). When the title names a lower level as
 * well, the posting has both ("Medior/Senior Developer").
 */
export function withTitleLevels(title: string | null, levels: string[] | null): string[] | null {
	if (!title) return levels;
	const named = TITLE_LEVELS.filter(([, pattern]) => pattern.test(title)).map(([level]) => level);
	if (!named.length) return levels;
	const read = normalizeExperienceLevels(levels) ?? [];
	if (read.some((level) => SENIOR_OR_ABOVE.has(level))) return levels;
	if (/\b(?:junior|jr|medior|mid)\b/i.test(title)) return [...read, ...named];
	return read.some((level) => BELOW_MID.has(level)) ? levels : named;
}
