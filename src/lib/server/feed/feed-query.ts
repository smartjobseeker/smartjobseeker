/**
 * What a feed search task asks for, read out of the same columns a browser
 * task uses, and how a corpus posting becomes the `jobData` `upsertJob` takes.
 *
 * A feed task is an ordinary `search_tasks` row whose platform has
 * `fetch_mode = 'feed'` (planning/ATS-FEEDS.md, Phase 2). Its `search_term`
 * is the full-text query, its `search_filters` are the vocabulary in oss
 * `job-platforms/search-filters.ts`, which `ats_postings` stores one-to-one,
 * and its "where" is `search_places` (picked places: a city or a province
 * counts as its country, a region as its members) and `search_remote_anywhere`
 * (remote postings open worldwide too). Without a place it looks where the
 * profile can work (`withReach`). A task from before the picker has a
 * `search_location` text instead, a list of countries plus the word "remote";
 * it is read next to the places, as the match settings read their leftover
 * texts (planning/STRUCTURED-LOCATIONS.md, Phase 3). Everything here is pure so
 * it can be tested without a database.
 */
import { countryFromLocation, REGION_CODES } from '../ats/geo.js';
import type {
	EmploymentType,
	ExperienceLevel,
	HoursCommitment,
	WorkLocation
} from '../ats/types.js';
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import type { AtsPostings } from '#lib/server/db/schema.ts';
import type { Place } from '#lib/data/places.ts';
import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
import type { ParsedJobDescription } from '#lib/server/jobs/parse-job-description.ts';

export interface FeedCriteria {
	/** The `websearch_to_tsquery` input, or null for every posting. */
	terms: string | null;
	workLocations: WorkLocation[];
	employmentTypes: EmploymentType[];
	hoursCommitments: HoursCommitment[];
	experienceLevels: ExperienceLevel[];
	/** Only postings published within this many days; null for no window. */
	sinceDays: number | null;
	/** ISO alpha-2 codes; empty for every country. */
	countries: string[];
	/** With `countries`: also take remote postings that are not held to a place. */
	remoteAnywhere: boolean;
	/** With `remoteAnywhere`: those held to other countries too (`match_config.remote_abroad`). */
	remoteAbroad: boolean;
	/** Location words nothing could read, for the run log. */
	unreadLocations: string[];
	limit: number;
	/** What the match settings rule out whatever the task says (`withPreferences`). */
	preferences?: FeedPreferences;
}

/** The match settings as a feed knows them; an empty list rules out nothing. */
export interface FeedPreferences {
	workLocations: WorkLocation[];
	/** One wish in two fields: "Full-time" is hours, "Contract" is an employment type. */
	hoursCommitments: HoursCommitment[];
	employmentTypes: EmploymentType[];
	experienceLevels: ExperienceLevel[];
}

export interface FeedTaskFields {
	search_term: string | null;
	search_location: string | null;
	search_places?: Place[] | null;
	search_remote_anywhere?: boolean | null;
	search_filters: Record<string, string | string[]> | null;
	max_jobs: number | null;
}

const DEFAULT_LIMIT = 25;
const WORK_LOCATIONS: WorkLocation[] = ['remote', 'hybrid', 'onsite'];
const EMPLOYMENT_TYPES: EmploymentType[] = ['permanent', 'contract', 'internship', 'temporary'];
const HOURS: HoursCommitment[] = ['fulltime', 'parttime'];
const EXPERIENCE: ExperienceLevel[] = ['entry', 'mid', 'senior', 'lead', 'executive'];
const SINCE_DAYS: Record<string, number> = { '24h': 1, week: 7, month: 30 };
const REMOTE_WORDS = new Set(['remote', 'anywhere', 'worldwide', 'global']);

function values(filters: Record<string, string | string[]> | null, key: string): string[] {
	const v = filters?.[key];
	const list = v == null ? [] : Array.isArray(v) ? v : [v];
	return list.map((x) => String(x).trim().toLowerCase()).filter((x) => x && x !== 'any');
}

function pick<T extends string>(all: readonly T[], wanted: string[]): T[] {
	const out = all.filter((a) => wanted.includes(a));
	// Every value asked for means no filter at all.
	return out.length === all.length ? [] : out;
}

/** The countries and the remote flag out of a task's "where" text. */
export function parseWhere(text: string | null | undefined): {
	countries: string[];
	remoteAnywhere: boolean;
	unread: string[];
} {
	const countries = new Set<string>();
	const unread: string[] = [];
	let remoteAnywhere = false;
	for (const raw of (text ?? '').split(/[,;\n]+/)) {
		const part = raw.trim();
		if (!part) continue;
		if (REMOTE_WORDS.has(part.toLowerCase())) {
			remoteAnywhere = true;
			continue;
		}
		// A region a preferred place names ("Europe") is its countries.
		const region = REGION_CODES.get(part.toLowerCase());
		const code = region ? null : countryFromLocation(part);
		if (region) region.forEach((c) => countries.add(c));
		else if (code) countries.add(code);
		else unread.push(part);
	}
	return { countries: [...countries], remoteAnywhere, unread };
}

export function feedCriteriaFrom(task: FeedTaskFields): FeedCriteria {
	const f = task.search_filters ?? {};
	// The legacy `job_type` key carries both an hours and an employment answer.
	const legacy = values(f, 'job_type');
	const hours = pick(HOURS, [...values(f, 'hours_commitment'), ...legacy]);
	const employment = pick(EMPLOYMENT_TYPES, [...values(f, 'employment_type'), ...legacy]);
	const since = values(f, 'time_posted')
		.map((v) => SINCE_DAYS[v])
		.filter((n): n is number => !!n);
	const where = parseWhere(task.search_location);
	const countries = new Set(where.countries);
	for (const place of task.search_places ?? []) place.countries.forEach((c) => countries.add(c));
	return {
		terms: task.search_term?.trim() || null,
		workLocations: pick(WORK_LOCATIONS, values(f, 'work_location')),
		employmentTypes: employment,
		hoursCommitments: hours,
		experienceLevels: pick(EXPERIENCE, values(f, 'experience_level')),
		sinceDays: since.length ? Math.max(...since) : null,
		countries: [...countries],
		remoteAnywhere: !!task.search_remote_anywhere || where.remoteAnywhere,
		remoteAbroad: false,
		unreadLocations: where.unread,
		// Capped here too: a task saved before there was a maximum keeps its number.
		limit:
			task.max_jobs && task.max_jobs > 0 ? Math.min(task.max_jobs, MAX_JOBS_PER_RUN) : DEFAULT_LIMIT
	};
}

/**
 * The criteria with where the profile can work: a task without a place takes
 * its countries, and remote postings held to other countries come in only when
 * its Job Preferences ask for those.
 *
 * "Remote from any country" used to take every remote posting, the ones only
 * open to people in the US included. On 2026-12-31 the first eight jobs from
 * Himalayas and Jobicy were all for countries the applicant doesn't live in.
 */
export function withReach(
	c: FeedCriteria,
	reach: { countries: string[]; remoteAbroad: boolean }
): FeedCriteria {
	const criteria = { ...c, remoteAbroad: reach.remoteAbroad };
	if (c.countries.length || !reach.countries.length) return criteria;
	return { ...criteria, countries: reach.countries, remoteAnywhere: true };
}

const JOB_TYPE_HOURS: Record<string, HoursCommitment> = {
	'Full-time': 'fulltime',
	'Part-time': 'parttime'
};
/** A temporary job is stored as a contract (`EMPLOYMENT_LABEL`), so who wants those wants it too. */
const JOB_TYPE_EMPLOYMENT: Record<string, EmploymentType[]> = {
	Contract: ['contract', 'temporary'],
	Freelance: ['contract', 'temporary'],
	Internship: ['internship']
};
const WORK_LOCATION_KEYS: Record<string, WorkLocation> = {
	Remote: 'remote',
	Hybrid: 'hybrid',
	'On-site': 'onsite'
};

/**
 * The criteria with the match settings as their limit. A job outside those is
 * never scored (`eligibility.ts`), so importing it is paid for and seen by
 * nobody: 84 of the 340 jobs of one search, most of them for their level
 * (2026-12-31). What a posting does not say rules nothing out.
 */
export function withPreferences(
	c: FeedCriteria,
	settings: { work_location: string[]; job_types: string[]; experience_levels: string[] }
): FeedCriteria {
	const known = <T>(labels: string[], keys: Record<string, T>) => [
		...new Set(labels.map((label) => keys[label]).filter((key) => key !== undefined))
	];
	const levels = toExperienceBuckets(settings.experience_levels);
	return {
		...c,
		preferences: {
			workLocations: known(settings.work_location, WORK_LOCATION_KEYS),
			hoursCommitments: known(settings.job_types, JOB_TYPE_HOURS),
			employmentTypes: [...new Set(known(settings.job_types, JOB_TYPE_EMPLOYMENT).flat())],
			experienceLevels: EXPERIENCE.filter((level) => levels.includes(level))
		}
	};
}

/**
 * Ever wider criteria: without the task's date limit first, then without its
 * levels and job types too, each with what was dropped in words. Empty when the
 * task sets none of them. The keywords, the places, the work location and the
 * match settings stay.
 */
export function loosened(c: FeedCriteria): { criteria: FeedCriteria; without: string }[] {
	const steps: { criteria: FeedCriteria; without: string }[] = [];
	const undated = { ...c, sinceDays: null };
	if (c.sinceDays) steps.push({ criteria: undated, without: 'date limit' });
	const kinds = [
		c.sinceDays ? 'date limit' : null,
		c.experienceLevels.length ? 'level' : null,
		c.hoursCommitments.length || c.employmentTypes.length ? 'job type' : null
	].filter((name) => name !== null);
	if (kinds.length > steps.length) {
		steps.push({
			criteria: { ...undated, experienceLevels: [], hoursCommitments: [], employmentTypes: [] },
			without: new Intl.ListFormat('en', { type: 'conjunction' }).format(kinds)
		});
	}
	return steps;
}

/** One line for the run log saying what the query asked for. */
export function describeCriteria(c: FeedCriteria): string {
	const parts = [
		c.terms ? `"${c.terms}"` : 'every posting',
		c.workLocations.length ? c.workLocations.join('/') : null,
		c.employmentTypes.length ? c.employmentTypes.join('/') : null,
		c.hoursCommitments.length ? c.hoursCommitments.join('/') : null,
		c.experienceLevels.length ? c.experienceLevels.join('/') : null,
		c.countries.length
			? `in ${c.countries.join(', ')}${c.remoteAnywhere ? remoteWords(c) : ''}`
			: 'any country',
		c.sinceDays ? `last ${c.sinceDays} days` : null,
		`up to ${c.limit}`
	];
	return parts.filter(Boolean).join(', ');
}

const remoteWords = (c: FeedCriteria) =>
	c.remoteAbroad ? ' or remote anywhere' : ' or remote worldwide';

/** Labels the oss normalizers (`job-normalize.ts`) read back into their canonical values. */
const WORK_LOCATION_LABEL: Record<WorkLocation, string> = {
	remote: 'Remote',
	hybrid: 'Hybrid',
	onsite: 'On-site'
};
const HOURS_LABEL: Record<HoursCommitment, string> = {
	fulltime: 'Full-time',
	parttime: 'Part-time'
};
const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
	permanent: 'Permanent',
	contract: 'Contract',
	internship: 'Internship',
	temporary: 'Temporary'
};
const EXPERIENCE_LABEL: Record<ExperienceLevel, string> = {
	entry: 'Entry level',
	mid: 'Mid level',
	senior: 'Senior',
	lead: 'Lead',
	executive: 'Executive'
};

/** A posting as `queryPostings` returns it: raw SQL rows carry timestamps as strings. */
export type FeedPosting = Omit<
	Pick<
		AtsPostings,
		| 'title'
		| 'company_name'
		| 'location_text'
		| 'city'
		| 'country_code'
		| 'work_location'
		| 'employment_type'
		| 'hours_commitment'
		| 'experience_level'
		| 'salary_min'
		| 'salary_max'
		| 'salary_currency'
		| 'salary_period'
		| 'content_text'
		| 'source_url'
	>,
	never
> & {
	published_at: Date | string | null;
	first_seen_at: Date | string;
};

function asDate(x: Date | string | null | undefined): Date | null {
	if (x == null) return null;
	const d = x instanceof Date ? x : new Date(x);
	return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The provider's typed fields win over the model's guesses; the model fills
 * what no provider carries (skills, responsibilities, soft skills, the company
 * description). `job_poster` is the company, which is also what keeps
 * `upsertJob`'s content key (title + poster + date + location) from merging a
 * feed posting with a board listing of the same job.
 */
export function postingToJobData(posting: FeedPosting, parsed: ParsedJobDescription | null) {
	const hours =
		posting.hours_commitment && HOURS_LABEL[posting.hours_commitment as HoursCommitment];
	const employment =
		posting.employment_type && EMPLOYMENT_LABEL[posting.employment_type as EmploymentType];
	// Both are kept, so a full-time contract also reaches who only wants contracts.
	// "Permanent" is not: it is stored as full-time, which a part-time job is not.
	const said = [hours, employment === EMPLOYMENT_LABEL.permanent && hours ? null : employment];
	const jobType = said.filter(Boolean).join(', ') || (parsed?.job_type ?? null);
	const hasSalary = posting.salary_min != null || posting.salary_max != null;
	return {
		title: posting.title,
		job_description: parsed?.job_description || posting.content_text,
		company_description: parsed?.company_description ?? null,
		company: posting.company_name ?? parsed?.company ?? null,
		job_poster: posting.company_name ?? parsed?.company ?? null,
		date_posted: asDate(posting.published_at) ?? asDate(posting.first_seen_at),
		location: posting.location_text ?? posting.city ?? parsed?.location ?? null,
		remote:
			(posting.work_location && WORK_LOCATION_LABEL[posting.work_location as WorkLocation]) ??
			parsed?.remote ??
			null,
		experience_levels: posting.experience_level
			? [EXPERIENCE_LABEL[posting.experience_level as ExperienceLevel]]
			: (parsed?.experience_levels ?? null),
		job_type: jobType,
		salary_min: hasSalary ? posting.salary_min : (parsed?.salary_min ?? null),
		salary_max: hasSalary ? posting.salary_max : (parsed?.salary_max ?? null),
		salary_currency: hasSalary ? posting.salary_currency : (parsed?.salary_currency ?? null),
		salary_period: hasSalary ? posting.salary_period : (parsed?.salary_period ?? null),
		salary_duration_weeks: parsed?.salary_duration_weeks ?? null,
		skills_required: parsed?.skills_required ?? null,
		skills_preferred: parsed?.skills_preferred ?? null,
		responsibilities: parsed?.responsibilities ?? null,
		soft_skills: parsed?.soft_skills ?? null,
		status: 'hiring',
		source_html_stripped: posting.content_text,
		ai_chat_extraction: parsed?.ai_chat_extraction ?? null
	};
}
