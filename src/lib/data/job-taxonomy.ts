/**
 * Centralized job taxonomy: canonical types, aliases, and multilingual variants.
 *
 * This is the SINGLE SOURCE OF TRUTH for job type, work location, and experience
 * level classifications. All normalization, display labeling, and SQL filter
 * expansion should derive from this file and `job-taxonomy/regions.ts`, which
 * holds the regions.
 *
 * Consumers:
 *   - format.ts (UI display labels)
 *   - matcher.ts (in-memory normalization for matching)
 *   - eligibility.ts (SQL filter expansion)
 *   - config/+page.server.ts (match preference options)
 *
 * To add a new alias or language variant, add it here. All consumers pick it up
 * automatically.
 */

import type { TaxonomyCategory, Pattern } from './job-taxonomy/types';
import { REGIONS } from './job-taxonomy/regions';

export type { TaxonomyCategory } from './job-taxonomy/types';
export { REGIONS } from './job-taxonomy/regions';

// ============================================================================
// Job Types
// ============================================================================

export const JOB_TYPES: TaxonomyCategory = {
	values: [
		{
			canonical: 'full_time',
			label: 'Full-time',
			aliases: [
				{ text: 'full_time' },
				{ text: 'full-time' },
				{ text: 'fulltime' },
				{ text: 'permanent', displayLabel: 'Permanent' },
				// Dutch
				{ text: 'voltijd' },
				{ text: 'vast contract' },
				// German
				{ text: 'vollzeit' },
				{ text: 'festanstellung' },
				// French
				{ text: 'temps plein' },
				{ text: 'cdi' },
				// Spanish
				{ text: 'tiempo completo' },
				{ text: 'jornada completa' }
			]
		},
		{
			canonical: 'part_time',
			label: 'Part-time',
			aliases: [
				{ text: 'part_time' },
				{ text: 'part-time' },
				{ text: 'parttime' },
				// Dutch
				{ text: 'deeltijd' },
				// German
				{ text: 'teilzeit' },
				// French
				{ text: 'temps partiel' },
				// Spanish
				{ text: 'tiempo parcial' },
				{ text: 'media jornada' }
			]
		},
		{
			canonical: 'contract',
			label: 'Contract',
			aliases: [
				{ text: 'contract' },
				{ text: 'one-time project' },
				{ text: 'one time project' },
				{ text: 'contractor', displayLabel: 'Contractor' },
				{ text: 'freelance', displayLabel: 'Freelance' },
				{ text: 'fixed-price' },
				{ text: 'hourly' },
				{ text: 'hourly contract' },
				{ text: 'temporary', displayLabel: 'Temporary' },
				{ text: 'temp-to-hire', displayLabel: 'Temp to Hire' },
				{ text: 'ftc' },
				{ text: 'freelance contract' },
				{ text: 'contractor assignment freelancer' },
				// Dutch
				{ text: 'zzp', displayLabel: 'ZZP' },
				{ text: 'freelance opdracht' },
				{ text: 'tijdelijk', displayLabel: 'Tijdelijk' },
				{ text: 'detachering', displayLabel: 'Detachering' },
				// German
				{ text: 'freiberuflich', displayLabel: 'Freiberuflich' },
				{ text: 'zeitarbeit', displayLabel: 'Zeitarbeit' },
				{ text: 'befristet' },
				// French
				{ text: 'cdd' },
				{ text: 'mission' },
				{ text: 'intérim', displayLabel: 'Intérim' },
				// Spanish
				{ text: 'autónomo', displayLabel: 'Autónomo' },
				{ text: 'temporal', displayLabel: 'Temporal' },
				{ text: 'por proyecto' }
			],
			patterns: [
				{ pattern: 'freelance', mode: 'includes' },
				{ pattern: 'contractor', mode: 'includes' }
			]
		},
		{
			canonical: 'internship',
			label: 'Internship',
			aliases: [
				{ text: 'internship' },
				{ text: 'intern' },
				// Dutch
				{ text: 'stage' },
				{ text: 'stagiair' },
				// German
				{ text: 'praktikum' },
				// French
				{ text: 'stage', displayLabel: 'Stage' },
				// Spanish
				{ text: 'prácticas' },
				{ text: 'pasantía' }
			]
		}
	]
};

// ============================================================================
// Work Locations
// ============================================================================

export const WORK_LOCATIONS: TaxonomyCategory = {
	values: [
		{
			canonical: 'remote',
			label: 'Remote',
			aliases: [
				{ text: 'remote' },
				{ text: 'fully remote' },
				{ text: 'remote (no onsite)' },
				{ text: 'work from home' },
				// "Worldwide" and "Anywhere" name a work arrangement, not a place. They
				// were the single largest group of jobs with an unclassifiable
				// office_location — 804 rows of "Worldwide" on preview alone.
				{ text: 'worldwide' },
				{ text: 'wereldwijd' },
				{ text: 'anywhere' },
				// Dutch. "thuiswerk"/"thuiswerken" were here; "werk van thuis" is the
				// more common phrasing and was not, which left 326 rows unreadable.
				{ text: 'thuiswerk' },
				{ text: 'thuiswerken' },
				{ text: 'werk van thuis' },
				{ text: 'werken van thuis' },
				// German
				{ text: 'homeoffice' },
				{ text: 'home office' },
				// French
				{ text: 'télétravail' },
				// Spanish
				{ text: 'teletrabajo' },
				{ text: 'remoto' },
				// Company-speak for the same thing
				{ text: 'distributed' }
			],
			patterns: [
				{ pattern: 'remote', mode: 'startsWith' },
				// "Thuiswerk in Nederland" and friends
				{ pattern: 'thuiswerk', mode: 'startsWith' },
				{ pattern: 'werk van thuis', mode: 'startsWith' },
				// Forms that say remote without leading with the word, so neither the
				// exact alias nor the startsWith above could see them: "100% Remote",
				// "Work fully remote, globally", "Home based - EMEA".
				{ pattern: '% remote', mode: 'includes' },
				{ pattern: 'fully remote', mode: 'includes' },
				{ pattern: 'home based', mode: 'includes' }
			]
		},
		{
			canonical: 'hybrid',
			label: 'Hybrid',
			aliases: [
				{ text: 'hybrid' },
				{ text: 'hybride' },
				// Dutch
				{ text: 'in overleg' },
				// English
				{ text: 'flexible' },
				{ text: 'negotiable' },
				{ text: 'by agreement' },
				{ text: 'by mutual agreement' },
				{ text: 'by arrangement' },
				// German
				{ text: 'nach absprache' },
				{ text: 'nach vereinbarung' },
				{ text: 'flexibel' },
				// French
				{ text: 'en concertation' },
				{ text: 'selon accord' },
				{ text: 'à convenir' },
				{ text: 'à définir' },
				{ text: 'en accord' },
				// Spanish
				{ text: 'a convenir' },
				{ text: 'según acuerdo' },
				{ text: 'negociable' },
				// Portuguese
				{ text: 'a combinar' },
				{ text: 'a negociar' }
			],
			patterns: [{ pattern: 'hybrid', mode: 'includes' }]
		},
		{
			canonical: 'onsite',
			label: 'On-site',
			aliases: [
				{ text: 'onsite' },
				{ text: 'on-site' },
				{ text: 'on_site' },
				{ text: 'on site' },
				// Consultancy phrasing — the site is the client's, but it is on-site.
				{ text: 'customer site' },
				{ text: 'client site' },
				// German
				{ text: 'vor ort' },
				// French
				{ text: 'sur site' },
				{ text: 'sur place' },
				// Spanish
				{ text: 'presencial' },
				// Dutch
				{ text: 'op locatie' }
			]
		}
	]
};

// ============================================================================
// Experience Levels
// ============================================================================

export const EXPERIENCE_LEVELS: TaxonomyCategory = {
	values: [
		{
			canonical: 'entry',
			label: 'Entry Level',
			aliases: [
				{ text: 'entry' },
				{ text: 'entry_level' },
				{ text: 'entry-level' },
				{ text: 'entry level' }
			]
		},
		{
			canonical: 'junior',
			label: 'Junior',
			aliases: [{ text: 'junior' }]
		},
		{
			canonical: 'mid',
			label: 'Mid Level',
			aliases: [
				{ text: 'mid' },
				{ text: 'mid_level' },
				{ text: 'mid-level' },
				{ text: 'mid level' },
				{ text: 'medior' }
			]
		},
		{
			canonical: 'mid_senior',
			label: 'Mid-Senior',
			aliases: [{ text: 'mid_senior' }, { text: 'mid-senior' }, { text: 'mid senior' }]
		},
		{
			canonical: 'senior',
			label: 'Senior',
			aliases: [{ text: 'senior' }]
		},
		{
			canonical: 'lead',
			label: 'Lead',
			aliases: [{ text: 'lead' }]
		},
		{
			canonical: 'principal',
			label: 'Principal',
			aliases: [{ text: 'principal' }]
		},
		{
			canonical: 'staff',
			label: 'Staff',
			aliases: [{ text: 'staff' }]
		},
		{
			canonical: 'director',
			label: 'Director',
			aliases: [{ text: 'director' }]
		},
		{
			canonical: 'executive',
			label: 'Executive',
			aliases: [{ text: 'executive' }]
		},
		{
			canonical: 'internship',
			label: 'Internship',
			aliases: [{ text: 'internship' }]
		}
	]
};

// ============================================================================
// Region classifier
// ============================================================================

const _regionNormalizeMap = buildNormalizeMap(REGIONS);
const _regionPatterns = getPatterns(REGIONS);
/** Compiled once at module load — classifyRegion runs per job row. */
const _regionRegexes = new Map(
	_regionPatterns.filter((p) => p.mode === 'regex').map((p) => [p.pattern, new RegExp(p.pattern)])
);

/**
 * Classify a job's office_location string into a canonical region.
 * Returns the canonical region key or null if unclassifiable.
 *
 * Strategy:
 * 1. Strip work arrangement suffixes like "(Remote)", "(Hybrid)", "(On-site)"
 * 2. Try exact match against aliases
 * 3. Try pattern matching (substring/prefix)
 *
 * Region priority: more specific regions (US, UK) are checked before
 * broader ones (Western Europe) via pattern definition order.
 */
export function classifyRegion(location: string | null | undefined): string | null {
	if (!location) return null;

	// Strip work arrangement suffixes
	const cleaned = location
		.replace(/\s*\((?:remote|hybrid|on-?site)\)\s*/gi, '')
		.trim()
		.toLowerCase();

	if (!cleaned) return null;

	// Exact match
	const exact = _regionNormalizeMap.get(cleaned);
	if (exact) return exact;

	// Pattern match — order matters: US state patterns are checked first,
	// then UK, then Western Europe, etc.
	for (const p of _regionPatterns) {
		if (p.mode === 'includes' && cleaned.includes(p.pattern)) {
			return p.canonical;
		}
		if (p.mode === 'startsWith' && cleaned.startsWith(p.pattern)) {
			return p.canonical;
		}
		if (p.mode === 'regex' && _regionRegexes.get(p.pattern)!.test(cleaned)) {
			return p.canonical;
		}
	}

	return null;
}

/**
 * Placeholders that appear in `office_location` and are not places.
 *
 * Kept separate from the region patterns because the two answer different
 * questions. `classifyRegion` returning null means "no region", which is the
 * right answer for both "Onbekend" and a French town nobody has added a pattern
 * for yet — and those want opposite responses. Only the second is a defect.
 */
const NON_LOCATION_PLACEHOLDERS = new Set([
	'-',
	'--',
	'---',
	'?',
	'n/a',
	'n.a.',
	'na',
	'none',
	'null',
	'undefined',
	'tbd',
	'tba',
	'unknown',
	'onbekend', // Dutch
	'inconnu', // French
	'unbekannt' // German
]);

const _jobTypeNormalizeMap = buildNormalizeMap(JOB_TYPES);

/**
 * True when a location string is not a place and never will be — a
 * placeholder, or an employment type that landed in the location field.
 *
 * This exists for the region audit, which counts "has a location the classifier
 * cannot read" as its defect number. Without this split, "Freelance" and "-"
 * sit in that count forever, asking to be fixed by a classifier pattern that
 * would be wrong to write: they are not misclassified places, they are not
 * places. The audit already draws the same distinction for work *arrangements*
 * ("Worldwide"); employment types are the same mistake one column over.
 *
 * Deliberately excluded: timezone abbreviations. "EST" is either Eastern
 * Standard Time or the ISO code for Estonia, and guessing wrong files a job on
 * the wrong continent. It stays a real miss until a human decides.
 */
export function isNonLocation(value: string | null | undefined): boolean {
	if (!value) return true;

	const cleaned = value
		.replace(/\s*\((?:remote|hybrid|on-?site)\)\s*/gi, '')
		.trim()
		.toLowerCase();

	if (!cleaned) return true;
	if (NON_LOCATION_PLACEHOLDERS.has(cleaned)) return true;

	// An employment type in the location column — "Freelance", "Contract".
	return _jobTypeNormalizeMap.has(cleaned);
}

// ============================================================================
// Derived helpers — used by consumers
// ============================================================================

/** Strip all separators (hyphens, underscores, spaces) and lowercase */
function strip(s: string): string {
	return s.toLowerCase().replace(/[-_\s]/g, '');
}

/**
 * Build a display label map: lowercased alias → display string.
 * Used by format.ts for UI rendering.
 */
export function buildDisplayMap(category: TaxonomyCategory): Map<string, string> {
	const map = new Map<string, string>();
	for (const val of category.values) {
		for (const alias of val.aliases) {
			map.set(alias.text, alias.displayLabel ?? val.label);
		}
	}
	return map;
}

/**
 * Build a normalization map: lowercased alias → canonical value.
 * Used by matcher.ts for in-memory matching.
 */
export function buildNormalizeMap(category: TaxonomyCategory): Map<string, string> {
	const map = new Map<string, string>();
	for (const val of category.values) {
		for (const alias of val.aliases) {
			map.set(alias.text, val.canonical);
		}
	}
	return map;
}

/**
 * Get all patterns for a category, with their canonical values.
 * Used by matcher.ts for fuzzy matching after exact lookup fails.
 */
export function getPatterns(category: TaxonomyCategory): (Pattern & { canonical: string })[] {
	const result: (Pattern & { canonical: string })[] = [];
	for (const val of category.values) {
		for (const p of val.patterns ?? []) {
			result.push({ ...p, canonical: val.canonical });
		}
	}
	return result;
}

/**
 * Build family expansion map: canonical → set of stripped alias forms.
 * Used by eligibility.ts for SQL filter expansion.
 *
 * Strips hyphens, underscores, and spaces so "one-time project" becomes
 * "onetimeproject", matching the normalizeValue() in eligibility.ts.
 */
export function buildFamilyMap(category: TaxonomyCategory): Map<string, string[]> {
	const map = new Map<string, string[]>();
	for (const val of category.values) {
		const stripped = new Set<string>();
		for (const alias of val.aliases) {
			stripped.add(strip(alias.text));
		}
		// Also add pattern strings as stripped entries for contains-matching
		for (const p of val.patterns ?? []) {
			stripped.add(strip(p.pattern));
		}
		map.set(strip(val.canonical), Array.from(stripped));
	}
	return map;
}

/**
 * Get canonical labels for config/preference UI options.
 * Returns labels in definition order.
 */
export function getOptionLabels(category: TaxonomyCategory): string[] {
	return category.values.map((v) => v.label);
}

/**
 * Display-label pattern matching: check patterns for a value not found via exact lookup.
 * Returns the display label if a pattern matches, or null.
 */
export function matchPatternDisplay(category: TaxonomyCategory, input: string): string | null {
	const lower = input.toLowerCase();
	for (const val of category.values) {
		for (const p of val.patterns ?? []) {
			if (p.mode === 'includes' && lower.includes(p.pattern)) return val.label;
			if (p.mode === 'startsWith' && lower.startsWith(p.pattern)) {
				return val.label;
			}
		}
	}
	return null;
}
