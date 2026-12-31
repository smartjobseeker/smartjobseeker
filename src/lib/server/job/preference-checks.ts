/**
 * A job against the standing preferences of Job Preferences that have a yes or no
 * answer: work arrangement, employment type and experience level.
 *
 * Two readers. The matcher refuses an imported job that misses one
 * (matcher/eligibility.ts), and the preference fit weighs every scored job on
 * them (preference-fit-store.ts), which is what makes a changed preference
 * reach jobs that were scored under the old one. A module of its own because
 * the second is imported by every page that saves a preference, and the
 * matcher's queries need not come along.
 */
import {
	buildNormalizeMap,
	getPatterns,
	JOB_TYPES,
	WORK_LOCATIONS
} from '#lib/data/job-taxonomy.ts';
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import type { Jobs as jobs } from '#lib/server/db/schema.ts';
import { hasArrayOverlap } from './matcher-utils.ts';
import type { JobMatchConfig } from './matcher/config.ts';

// Taxonomy-derived lookup maps (built once at module load)
const workLocationMap = buildNormalizeMap(WORK_LOCATIONS);
const workLocationPatterns = getPatterns(WORK_LOCATIONS);
const jobTypeMap = buildNormalizeMap(JOB_TYPES);
const jobTypePatterns = getPatterns(JOB_TYPES);

/**
 * Normalize scraped work location strings to canonical values.
 * Aliases and patterns are defined in job-taxonomy.ts.
 */
function normalizeWorkLocation(loc: string): string {
	const t = loc.toLowerCase().trim();

	// Compound values like "On-site, Remote" or "On-site, Hybrid, Remote"
	// Split and return the most flexible option: remote > hybrid > onsite
	if (t.includes(',')) {
		const parts = t.split(',').map((p) => normalizeWorkLocation(p.trim()));
		if (parts.includes('remote')) return 'remote';
		if (parts.includes('hybrid')) return 'hybrid';
		if (parts.includes('onsite')) return 'onsite';
		return parts[0];
	}

	// Exact alias match
	const exact = workLocationMap.get(t);
	if (exact) return exact;

	// Pattern match (includes/startsWith)
	for (const p of workLocationPatterns) {
		if (p.mode === 'includes' && t.includes(p.pattern)) return p.canonical;
		if (p.mode === 'startsWith' && t.startsWith(p.pattern)) return p.canonical;
	}

	return loc;
}

/**
 * Normalize scraped job type strings to canonical values.
 * Aliases and patterns are defined in job-taxonomy.ts.
 */
function normalizeJobType(type: string): string {
	const t = type.toLowerCase().trim();

	// Exact alias match
	const exact = jobTypeMap.get(t);
	if (exact) return exact;

	// Pattern match (includes/startsWith)
	for (const p of jobTypePatterns) {
		if (p.mode === 'includes' && t.includes(p.pattern)) return p.canonical;
		if (p.mode === 'startsWith' && t.startsWith(p.pattern)) return p.canonical;
	}

	return type;
}

/** One preference the job was held against. */
export interface PreferenceCheck {
	key: 'work_mode' | 'job_type' | 'level';
	/** Whether the job falls outside it; null when the posting does not say. */
	misses: boolean | null;
	/** The job's own values, as the posting has them. */
	offers: string[];
	/** What the applicant asked for. */
	wants: string[];
}

/** The fields of a job the preference checks read. */
export type PreferenceFields = Pick<jobs, 'work_location' | 'job_types' | 'experience_levels'>;

const list = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

/**
 * The job against each preference the applicant has set: work arrangement,
 * employment type, experience level. A preference left empty is not in the
 * answer. Scraped values are normalized to canonical ones before comparing.
 */
export function preferenceChecks(
	job: PreferenceFields,
	config: Pick<JobMatchConfig, 'work_location' | 'job_types' | 'experience_levels'>
): PreferenceCheck[] {
	const checks: PreferenceCheck[] = [];

	if (config.work_location?.length) {
		const offers = list(job.work_location);
		checks.push({
			key: 'work_mode',
			misses: offers.length
				? !hasArrayOverlap(offers.map(normalizeWorkLocation), config.work_location)
				: null,
			offers,
			wants: config.work_location
		});
	}

	if (config.job_types?.length) {
		const offers = list(job.job_types);
		checks.push({
			key: 'job_type',
			misses: offers.length
				? !hasArrayOverlap(offers.map(normalizeJobType), config.job_types)
				: null,
			offers,
			wants: config.job_types
		});
	}

	// Both sides collapse to the canonical buckets — the job's fine-grained
	// taxonomy levels (junior, mid_senior, staff…) and the user's stored labels
	// alike — so this mirrors the source-side filter exactly.
	if (config.experience_levels?.length) {
		const offers = list(job.experience_levels);
		const jobBuckets = toExperienceBuckets(offers);
		const wantBuckets = toExperienceBuckets(config.experience_levels);
		checks.push({
			key: 'level',
			misses:
				jobBuckets.length && wantBuckets.length ? !hasArrayOverlap(jobBuckets, wantBuckets) : null,
			offers,
			wants: config.experience_levels
		});
	}

	return checks;
}
