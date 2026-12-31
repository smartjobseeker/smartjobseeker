/**
 * Searching `ats_postings`, the jobs the sweeps store: which ones a feed task
 * imports, and how many there are before it exists.
 */
import { dbDirect as db, sql } from '#lib/server/db/index.ts';
import type { ats_postings } from '#lib/server/db/schema.ts';
import type { ExperienceLevel } from '../ats/types.js';
import type { FeedCriteria, FeedPreferences } from './feed-query.js';
import { searchWords } from './search-words.js';

export type Hit = typeof ats_postings.$inferSelect;

function sqlList(values: string[]) {
	return sql.join(
		values.map((v) => sql`${v}`),
		sql`, `
	);
}

const TITLE = sql`to_tsvector('simple', p.title)`;
const asQuery = (words: string) => sql`websearch_to_tsquery('simple', ${words})`;
/** Every one of these is needed. */
const allOf = (words: string[]) => sql`(${sql.join(words.map(asQuery), sql` && `)})`;

/**
 * The keywords as a condition and an order: every word as it was typed, or
 * written another way in the title (`search-words.ts`). The postings with the
 * most of the words in their title come first. `simple` is the config the
 * tsvector was built with.
 */
function keywordSearch(terms: string) {
	const asTyped = asQuery(terms);
	const other = searchWords(terms);
	const needed = other ? allOf(other.words) : asTyped;
	const words = other?.words ?? terms.split(/\s+/).filter(Boolean);
	const inTitle = sql`(${sql.join(
		words.map((word) => sql`(${TITLE} @@ ${asQuery(word)})::int`),
		sql` + `
	)})`;
	return {
		matches: other
			? sql`p.tsv @@ ${needed} AND (p.tsv @@ ${asTyped} OR ${TITLE} @@ ${allOf(other.varied)})`
			: sql`p.tsv @@ ${asTyped}`,
		/** The title has the search in it: one or two words whole, of more at least half. */
		byTitle: sql`${inTitle} >= ${Math.max(Math.min(words.length, 2), Math.ceil(words.length / 2))}::int`,
		rank: sql`${inTitle} DESC, ts_rank(p.tsv, ${needed}) DESC`
	};
}

/**
 * Words that say a level in a title, for the feeds that have no field for it.
 * Only the clear ones: "lead" is also in "Lead Generation", and "staff" in
 * "Chief of Staff".
 */
const LEVEL_WORDS: Partial<Record<ExperienceLevel, string>> = {
	entry: 'junior or jr or intern or internship or trainee or apprentice or "working student"',
	mid: 'medior or "mid level"',
	senior: 'senior or sr'
};
/** With one of these a wanted level is in the title after all: "Senior / Lead Engineer". */
const ALSO_LEVEL: Partial<Record<ExperienceLevel, string>> = {
	...LEVEL_WORDS,
	lead: 'lead or principal or staff or head',
	executive: 'executive or director or chief or vp'
};
const NOT_A_LEVEL = '"senior living" or "senior care" or "senior home"';

/** The postings the match settings leave: see `withPreferences`. */
function preferred(p: FeedPreferences) {
	const where = [];
	if (p.workLocations.length) {
		where.push(sql`(p.work_location IS NULL OR p.work_location IN (${sqlList(p.workLocations)}))`);
	}
	const { hoursCommitments: hours, employmentTypes: employment } = p;
	if (hours.length || employment.length) {
		// Without hours a posting does not say whether it is full-time.
		const fits = [sql`p.hours_commitment IS NULL`];
		if (hours.length) fits.push(sql`p.hours_commitment IN (${sqlList(hours)})`);
		if (employment.length) fits.push(sql`p.employment_type IN (${sqlList(employment)})`);
		where.push(sql`(${sql.join(fits, sql` OR `)})`);
	}
	const levels = p.experienceLevels;
	if (levels.length) {
		const others = (Object.keys(LEVEL_WORDS) as ExperienceLevel[])
			.filter((level) => !levels.includes(level))
			.map((level) => LEVEL_WORDS[level]!);
		const wanted = [...levels.map((level) => ALSO_LEVEL[level]!), NOT_A_LEVEL];
		const byTitle = others.length
			? sql`(NOT ${TITLE} @@ ${asQuery(others.join(' or '))} OR ${TITLE} @@ ${asQuery(wanted.join(' or '))})`
			: sql`TRUE`;
		where.push(
			sql`(p.experience_level IN (${sqlList(levels)}) OR (p.experience_level IS NULL AND ${byTitle}))`
		);
	}
	return where;
}

/**
 * Which postings a search takes. Typed columns filter exactly; the keywords are
 * `keywordSearch`. A set country filter also admits remote postings that name no
 * place when the task said "remote", and those for other countries when the
 * profile wants them. `skipExisting` leaves out postings this profile already
 * has as a job.
 */
function matching(
	c: FeedCriteria,
	search: ReturnType<typeof keywordSearch> | null,
	{ profileId, skipExisting }: { profileId: number; skipExisting: boolean }
) {
	const where = [sql`p.closed_at IS NULL`];
	if (search) where.push(search.matches);
	// A null typed column is "the provider did not say", not a mismatch: Ashby
	// and Lever carry no seniority, Greenhouse no workplace. Unknown passes
	// here; the extraction on promotion fills the field and the match-time
	// eligibility check enforces it, the way a dropped filter is backstopped
	// for a browser-imported job. The first trial run excluded every Ashby posting on
	// a seniority filter nothing could have satisfied.
	const typed = (col: ReturnType<typeof sql>, values: string[]) =>
		sql`(${col} IS NULL OR ${col} IN (${sqlList(values)}))`;
	if (c.workLocations.length) where.push(typed(sql`p.work_location`, c.workLocations));
	if (c.employmentTypes.length) where.push(typed(sql`p.employment_type`, c.employmentTypes));
	if (c.hoursCommitments.length) where.push(typed(sql`p.hours_commitment`, c.hoursCommitments));
	if (c.experienceLevels.length) where.push(typed(sql`p.experience_level`, c.experienceLevels));
	if (c.sinceDays) where.push(sql`p.published_at > now() - make_interval(days => ${c.sinceDays})`);
	if (c.countries.length) {
		const wanted = sql`ARRAY[${sqlList(c.countries)}]::text[]`;
		// A region ("Remote - EMEA") counts for a remote or unstated posting,
		// not for an office somewhere in it (2026-11-15).
		const inCountries = sql`(p.country_codes && ${wanted} OR (p.region_countries && ${wanted} AND (p.work_location = 'remote' OR p.work_location IS NULL)))`;
		const heldToNoPlace = c.remoteAbroad
			? sql``
			: sql` AND p.country_codes = '{}' AND p.region_countries = '{}'`;
		where.push(
			c.remoteAnywhere
				? sql`(${inCountries} OR (p.work_location = 'remote'${heldToNoPlace}))`
				: inCountries
		);
	}
	if (c.preferences) where.push(...preferred(c.preferences));
	if (skipExisting) {
		where.push(
			sql`(p.job_id IS NULL OR NOT EXISTS (SELECT 1 FROM job_importers ji WHERE ji.job_id = p.job_id AND ji.profile_id = ${profileId}))`
		);
	}
	return sql.join(where, sql` AND `);
}

/** The postings a run imports, best first. */
export async function queryPostings(
	c: FeedCriteria,
	profileId: number,
	skipExisting: boolean,
	provider: string
): Promise<Hit[]> {
	const search = c.terms ? keywordSearch(c.terms) : null;
	const rank = search ? sql`${search.rank},` : sql``;
	// The task's platform is one ATS (its `job_platforms.key` is the provider),
	// so a task on Greenhouse searches Greenhouse boards, as its name says.
	const result = await db.execute(
		sql`SELECT p.* FROM ats_postings p JOIN ats_boards b ON b.id = p.board_id
		    WHERE b.provider = ${provider} AND ${matching(c, search, { profileId, skipExisting })}
		    ORDER BY ${rank} p.published_at DESC NULLS LAST, p.id DESC LIMIT ${c.limit}`
	);
	return result.rows as Hit[];
}

export interface PostingCount {
	/** Open, and not one of the profile's jobs yet. */
	jobs: number;
	/** Those posted in the last seven days. */
	thisWeek: number;
	/** Those with the search in their title. Null without keywords. */
	inTitle: number | null;
}

/** How many postings a search would find on each of these providers. */
export async function countPostings(
	c: FeedCriteria,
	profileId: number,
	providers: string[],
	skipExisting = true
): Promise<Map<string, PostingCount>> {
	const search = c.terms ? keywordSearch(c.terms) : null;
	const none: PostingCount = { jobs: 0, thisWeek: 0, inTitle: search && 0 };
	const counts = new Map(providers.map((provider) => [provider, none]));
	if (providers.length === 0) return counts;
	const result = await db.execute(
		sql`SELECT b.provider, count(*)::int AS jobs,
		      (count(*) FILTER (WHERE coalesce(p.published_at, p.first_seen_at) > now() - interval '7 days'))::int AS this_week,
		      ${search ? sql`(count(*) FILTER (WHERE ${search.byTitle}))::int` : sql`NULL::int`} AS in_title
		    FROM ats_postings p JOIN ats_boards b ON b.id = p.board_id
		    WHERE b.provider IN (${sqlList(providers)}) AND ${matching(c, search, { profileId, skipExisting })}
		    GROUP BY b.provider`
	);
	type Row = { provider: string; jobs: number; this_week: number; in_title: number | null };
	for (const row of result.rows as Row[]) {
		counts.set(row.provider, {
			jobs: row.jobs,
			thisWeek: row.this_week,
			inTitle: row.in_title
		});
	}
	return counts;
}
