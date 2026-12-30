/**
 * Shared job-listing query for the /jobs page and its infinite-scroll endpoint
 * (/jobs/list). Both the initial SSR load and subsequent scroll fetches go
 * through `listJobs` so filtering, sorting, and pagination stay identical.
 *
 * Sorting: default is newest-first (by posted date). `sort=top` ranks by a
 * freshness-decayed match score — the same ranking the home "Top Matches"
 * widget uses — so the best, freshest matches surface first and you scroll
 * down into progressively lower scores.
 */

import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { dbDirect as db, queryRaw, sqlJoin } from '#lib/server/db/index.ts';
import {
	job_importers,
	job_matches,
	job_statuses,
	jobs as jobsTable
} from '#lib/server/db/schema.ts';
import { buildVisibilityScope } from '#lib/server/job/match-counts.ts';
import { visibleJobsOnly } from '#lib/server/jobs/job-access.ts';
import {
	effectivePayMode,
	parsePayFilterMode,
	payFilterJobSql,
	payFilterSql,
	readPayFilter,
	type PayFilterMode
} from '#lib/server/salary/pay-fit-store.ts';

export interface JobListFilters {
	status: string;
	search: string;
	platform: string;
	workLocation: string;
	jobType: string;
	minScore: string;
	datePosted: string;
	sort: string;
	/** `any`, `fit` or `below`; empty follows the profile's Match Config. */
	pay: string;
}

/** How the list treated pay, for the filter control and the "hidden" line. */
export interface JobListPay {
	mode: PayFilterMode;
	/** True when the mode is the profile's standing choice rather than the URL's. */
	isDefault: boolean;
	tolerancePct: number;
	hasAsks: boolean;
	/** Jobs the `fit` mode left out, counted on the first page only. */
	hidden: number | null;
}

export interface JobListResult {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	jobs: any[];
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	matchesByJobId: Record<number, any>;
	savedJobIds: number[];
	rejectedJobIds: number[];
	/** The page's jobs that are corpus picks, shown as "Found for you". */
	foundForYouJobIds: number[];
	totalCount: number;
	pay: JobListPay;
	/**
	 * Jobs marked Not interested that this list left out, counted on the first
	 * page only. Null when the list asked for a mark itself, or further down.
	 */
	markedHidden: number | null;
}

export const JOB_LIST_PAGE_SIZE = 20;

// Freshness-decayed ranking on the total score for sort=top. Mirrors the home top-matches
// widget (grace window, then exponential decay) so "View all" shows more of the
// same ordering. No hard age floor here — older matches just sink, they aren't
// hidden, so you can still scroll to them.
const TOP_GRACE_DAYS = 14;
const TOP_HALFLIFE_DAYS = 21;
const TOP_ORDER = sql`
  jm.total_score * exp(
    -GREATEST(
      0,
      EXTRACT(epoch FROM now() - COALESCE(j.date_posted::timestamptz, j.date_created)) / 86400.0
        - ${TOP_GRACE_DAYS}
    ) / ${TOP_HALFLIFE_DAYS}
  ) DESC,
  jm.total_score DESC,
  j.date_posted DESC NULLS LAST
`;
const DATE_ORDER = sql`j.date_posted DESC NULLS LAST, j.date_created DESC`;

export function parseJobListFilters(url: URL): JobListFilters {
	return {
		status: url.searchParams.get('status') || '',
		search: url.searchParams.get('q') || '',
		platform: url.searchParams.get('platform') || '',
		workLocation: url.searchParams.get('workLocation') || '',
		jobType: url.searchParams.get('jobType') || '',
		minScore: url.searchParams.get('minScore') || '',
		datePosted: url.searchParams.get('datePosted') || '',
		sort: url.searchParams.get('sort') || '',
		pay: url.searchParams.get('pay') || ''
	};
}

/**
 * Which of the profile's own marks a list shows: the ones `status` asks for
 * (`saved`, `rejected`, or both), or with none everything but the jobs marked
 * Not interested. Asked of `jobs` alone, so an unscored job counts too: when
 * the marked lists went through `job_matches`, one saved before it was scored
 * was in neither.
 */
function markFilter(profileId: number, status: string): SQL {
	const marked = (values: string[]) => sql`EXISTS (
      SELECT 1 FROM job_statuses js
      WHERE js.profile_id = ${profileId} AND js.job_id = j.id
      AND js.status IN (${sqlJoin(values)})
    )`;
	const values = status
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean);
	return values.length > 0 ? marked(values) : sql`NOT ${marked(['rejected'])}`;
}

/**
 * Parse minScore into a SQL WHERE fragment.
 * "" (none), "unmatched" (no match row), "0" (scored, no match), "1" (any
 * match), "1-49" (range), "50"/"60"/… (min threshold).
 */
export function buildScoreFilter(minScore: string): {
	filter: SQL;
	isActive: boolean;
	isUnmatched: boolean;
} {
	if (!minScore) {
		return { filter: sql`TRUE`, isActive: false, isUnmatched: false };
	}
	if (minScore === 'unmatched') {
		return { filter: sql`TRUE`, isActive: true, isUnmatched: true };
	}
	if (minScore === '0') {
		return { filter: sql`jm.score = 0`, isActive: true, isUnmatched: false };
	}
	if (minScore.includes('-')) {
		const [min, max] = minScore.split('-').map(Number);
		return {
			filter: sql`jm.total_score BETWEEN ${min} AND ${max}`,
			isActive: true,
			isUnmatched: false
		};
	}
	const val = parseInt(minScore);
	if (val > 0) {
		return {
			filter: sql`jm.total_score >= ${val}`,
			isActive: true,
			isUnmatched: false
		};
	}
	return { filter: sql`TRUE`, isActive: false, isUnmatched: false };
}

/** SQL WHERE fragments for the JSON array columns. Jobs aliased as `j`. */
export function buildJsonFilters(workLocation: string, jobType: string): SQL {
	const fragments: SQL[] = [];

	if (workLocation) {
		const values = workLocation
			.split(',')
			.map((v) => v.trim())
			.filter(Boolean);
		if (values.length === 1) {
			fragments.push(sql`j.work_location::jsonb ? ${values[0]}`);
		} else if (values.length > 1) {
			fragments.push(sql`j.work_location::jsonb ?| array[${sqlJoin(values)}]`);
		}
	}

	if (jobType) {
		const values = jobType
			.split(',')
			.map((v) => v.trim())
			.filter(Boolean);
		if (values.length === 1) {
			fragments.push(sql`j.job_types::jsonb ? ${values[0]}`);
		} else if (values.length > 1) {
			fragments.push(sql`j.job_types::jsonb ?| array[${sqlJoin(values)}]`);
		}
	}

	if (fragments.length === 0) return sql`TRUE`;
	return fragments.reduce((acc, f) => sql`${acc} AND ${f}`);
}

async function countRows(fromWhere: SQL): Promise<number> {
	const [row] = await queryRaw<{ n: bigint }>(sql`SELECT COUNT(*) AS n ${fromWhere}`);
	return Number(row?.n ?? 0);
}

/**
 * `offset` counts jobs, not pages: marking a job takes it out of the list, so
 * someone who marked three and scrolls on is three short of a page boundary.
 */
export async function listJobs(
	profileId: number,
	filters: JobListFilters,
	offset: number,
	limit: number = JOB_LIST_PAGE_SIZE
): Promise<JobListResult> {
	const topSort = filters.sort === 'top';

	// Pay is filtered on the stored ratio (salary/pay-fit-store.ts). With no
	// `pay` in the URL the list follows Match Config, and says how many jobs that
	// left out, so a default that hides things is never a silent one. Not on a
	// Saved or Not interested view, though: a job they marked themselves is
	// theirs to see, whatever it pays.
	const paySetting = await readPayFilter(profileId);
	const requestedPay = parsePayFilterMode(filters.pay);
	const payMode = effectivePayMode(
		requestedPay,
		filters.status ? { hideBelowAsk: false } : paySetting
	);
	const pay: JobListPay = {
		mode: payMode,
		isDefault: requestedPay === null,
		tolerancePct: paySetting.tolerancePct,
		hasAsks: paySetting.hasAsks,
		hidden: null
	};
	const countHidden = payMode === 'fit' && offset === 0;
	const mark = markFilter(profileId, filters.status);
	const markedOut = markFilter(profileId, 'rejected');
	const countMarked = !filters.status && offset === 0;
	let markedHidden: number | null = null;

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let jobs: any[] = [];
	let totalCount: number;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let matchesByJobId: Record<number, any> = {};
	let savedJobIds: number[] = [];
	let rejectedJobIds: number[] = [];

	const jsonFilter = buildJsonFilters(filters.workLocation, filters.jobType);

	let searchFilter = sql`TRUE`;
	if (filters.search) {
		const searchPattern = `%${filters.search}%`;
		searchFilter = sql`(
      j.title ILIKE ${searchPattern}
      OR j.company ILIKE ${searchPattern}
      OR j.office_location ILIKE ${searchPattern}
      OR j.job_description ILIKE ${searchPattern}
    )`;
	}

	let platformFilter = sql`TRUE`;
	if (filters.platform) {
		const platformIds = filters.platform
			.split(',')
			.map((id) => parseInt(id.trim()))
			.filter((id) => !isNaN(id));
		if (platformIds.length === 1) {
			platformFilter = sql`j.job_platform_id = ${platformIds[0]}`;
		} else if (platformIds.length > 1) {
			platformFilter = sql`j.job_platform_id IN (${sqlJoin(platformIds)})`;
		}
	}

	let dateFilter = sql`TRUE`;
	if (filters.datePosted) {
		const days = parseInt(filters.datePosted);
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - days);
		dateFilter = sql`j.date_posted >= ${cutoffDate}`;
	}

	const {
		filter: scoreFilter,
		isActive: hasScoreFilter,
		isUnmatched
	} = buildScoreFilter(filters.minScore);

	if (isUnmatched) {
		// "Not yet matched" — jobs with no job_matches row for this profile.
		const { from, where } = buildVisibilityScope(profileId);

		const unmatchedWhere = sql`
      ${from}
      LEFT JOIN job_matches jm ON j.id = jm.job_id AND jm.profile_id = ${profileId}
      ${where}
      AND jm.id IS NULL
      AND ${searchFilter}
      AND ${platformFilter}
      AND ${dateFilter}
      AND ${jsonFilter}
    `;
		const jobRows = await queryRaw<{ id: number; cnt: bigint }>(sql`
      SELECT j.id, COUNT(*) OVER() as cnt
      ${unmatchedWhere}
      AND ${mark}
      ORDER BY ${DATE_ORDER}
      LIMIT ${limit}
      OFFSET ${offset}
    `);
		if (countMarked) {
			markedHidden = await countRows(sql`${unmatchedWhere} AND ${markedOut}`);
		}

		totalCount = jobRows.length > 0 ? Number(jobRows[0].cnt) : 0;
		const jobIds = jobRows.map((r) => r.id);

		if (jobIds.length > 0) {
			const fullJobs = await db.query.jobs.findMany({
				where: inArray(jobsTable.id, jobIds),
				with: {
					job_platform: { columns: { id: true, name: true, url: true } }
				}
			});
			const jobById = new Map(fullJobs.map((j) => [j.id, j]));
			jobs = jobIds.map((id) => jobById.get(id)).filter(Boolean) as typeof fullJobs;
		}
	} else if (hasScoreFilter || topSort) {
		// Query via job_matches when filtering by score or ranking by top matches.
		const orderBy = topSort ? TOP_ORDER : DATE_ORDER;
		// Top matches with no explicit threshold still excludes "scored, no match".
		const effectiveScoreFilter = topSort && !filters.minScore ? sql`jm.score > 0` : scoreFilter;

		const matchesWhere = sql`
      FROM job_matches jm
      JOIN jobs j ON j.id = jm.job_id
      WHERE jm.profile_id = ${profileId}
      AND ${effectiveScoreFilter}
      AND ${searchFilter}
      AND ${platformFilter}
      AND ${dateFilter}
      AND ${jsonFilter}
      ${visibleJobsOnly(profileId)}
    `;
		const matchRows = await queryRaw<{ id: number; cnt: bigint }>(sql`
      SELECT jm.id, COUNT(*) OVER() as cnt
      ${matchesWhere}
      AND ${mark}
      AND ${payFilterSql(payMode, paySetting.tolerancePct)}
      ORDER BY ${orderBy}
      LIMIT ${limit}
      OFFSET ${offset}
    `);
		if (countHidden) {
			pay.hidden = await countRows(
				sql`${matchesWhere} AND ${mark} AND ${payFilterSql('below', paySetting.tolerancePct)}`
			);
		}
		if (countMarked) {
			markedHidden = await countRows(
				sql`${matchesWhere} AND ${markedOut} AND ${payFilterSql(payMode, paySetting.tolerancePct)}`
			);
		}

		totalCount = matchRows.length > 0 ? Number(matchRows[0].cnt) : 0;
		const matchIds = matchRows.map((r) => r.id);

		if (matchIds.length > 0) {
			const fullMatches = await db.query.job_matches.findMany({
				where: inArray(job_matches.id, matchIds),
				with: {
					job: {
						with: {
							job_platform: { columns: { id: true, name: true, url: true } }
						}
					}
				}
			});

			const matchById = new Map(fullMatches.map((m) => [m.id, m]));
			const orderedMatches = matchIds
				.map((id) => matchById.get(id))
				.filter(Boolean) as typeof fullMatches;

			const matchJobIds = orderedMatches.map((m) => m.job_id);

			const jobStatusRows = await db.query.job_statuses.findMany({
				where: and(
					eq(job_statuses.profile_id, profileId),
					inArray(job_statuses.job_id, matchJobIds)
				),
				columns: { job_id: true, status: true }
			});
			const statusByJobId = Object.fromEntries(jobStatusRows.map((s) => [s.job_id, s.status]));

			jobs = orderedMatches.map((m) => m.job);
			matchesByJobId = Object.fromEntries(
				orderedMatches.map((m) => [
					m.job_id,
					{
						id: m.id,
						job: m.job_id,
						score: m.score,
						total_score: m.total_score,
						preference_fit: m.preference_fit,
						preference_parts: m.preference_parts,
						skill_match_percentage: m.skill_match_percentage,
						matched_skills: m.matched_skills,
						matched_skill_details: m.matched_skill_details,
						adjacent_skills: m.adjacent_skills,
						match_summary: m.match_summary,
						pay_ratio: m.pay_ratio,
						pay_ask: m.pay_ask,
						requirement_misses: m.requirement_misses
					}
				])
			);
			savedJobIds = matchJobIds.filter((id) => statusByJobId[id] === 'saved');
			rejectedJobIds = matchJobIds.filter((id) => statusByJobId[id] === 'rejected');
		}
	} else {
		// Everything, or only the jobs marked one way — query the jobs table directly.
		const jobsWhere = sql`
      FROM jobs j
      WHERE ${searchFilter}
      AND ${platformFilter}
      AND ${dateFilter}
      AND ${jsonFilter}
      ${visibleJobsOnly(profileId)}
    `;
		const jobRows = await queryRaw<{ id: number; cnt: bigint }>(sql`
      SELECT j.id, COUNT(*) OVER() as cnt
      ${jobsWhere}
      AND ${mark}
      AND ${payFilterJobSql(payMode, paySetting.tolerancePct, profileId)}
      ORDER BY ${DATE_ORDER}
      LIMIT ${limit}
      OFFSET ${offset}
    `);
		if (countHidden) {
			pay.hidden = await countRows(
				sql`${jobsWhere} AND ${mark} AND ${payFilterJobSql('below', paySetting.tolerancePct, profileId)}`
			);
		}
		if (countMarked) {
			markedHidden = await countRows(
				sql`${jobsWhere} AND ${markedOut} AND ${payFilterJobSql(payMode, paySetting.tolerancePct, profileId)}`
			);
		}

		totalCount = jobRows.length > 0 ? Number(jobRows[0].cnt) : 0;
		const jobIds = jobRows.map((r) => r.id);

		if (jobIds.length > 0) {
			const fullJobs = await db.query.jobs.findMany({
				where: inArray(jobsTable.id, jobIds),
				with: {
					job_platform: { columns: { id: true, name: true, url: true } }
				}
			});
			const jobById = new Map(fullJobs.map((j) => [j.id, j]));
			jobs = jobIds.map((id) => jobById.get(id)).filter(Boolean) as typeof fullJobs;

			const jobMatchRows = await db.query.job_matches.findMany({
				where: and(eq(job_matches.profile_id, profileId), inArray(job_matches.job_id, jobIds)),
				columns: {
					id: true,
					job_id: true,
					score: true,
					total_score: true,
					preference_fit: true,
					preference_parts: true,
					skill_match_percentage: true,
					matched_skills: true,
					matched_skill_details: true,
					adjacent_skills: true,
					match_summary: true,
					pay_ratio: true,
					pay_ask: true,
					requirement_misses: true
				}
			});

			const jobStatusRows = await db.query.job_statuses.findMany({
				where: and(eq(job_statuses.profile_id, profileId), inArray(job_statuses.job_id, jobIds)),
				columns: { job_id: true, status: true }
			});
			const statusByJobId = Object.fromEntries(jobStatusRows.map((s) => [s.job_id, s.status]));

			matchesByJobId = Object.fromEntries(jobMatchRows.map((m) => [m.job_id, m]));
			savedJobIds = jobIds.filter((id) => statusByJobId[id] === 'saved');
			rejectedJobIds = jobIds.filter((id) => statusByJobId[id] === 'rejected');
		}
	}

	// Corpus picks (sjs-ops planning/CORPUS-MATCHING.md) say "Found for you".
	const pageJobIds: number[] = jobs.map((j: { id: number }) => j.id);
	const foundForYouJobIds = pageJobIds.length
		? (
				await db.query.job_importers.findMany({
					where: and(
						eq(job_importers.profile_id, profileId),
						eq(job_importers.source, 'corpus'),
						inArray(job_importers.job_id, pageJobIds)
					),
					columns: { job_id: true }
				})
			).map((r) => r.job_id)
		: [];

	return {
		jobs,
		matchesByJobId,
		savedJobIds,
		rejectedJobIds,
		foundForYouJobIds,
		totalCount,
		pay,
		markedHidden
	};
}

/**
 * Stamp the jobs the list just showed as seen, once: `job_importers.shown_at`
 * keeps the first time and is never moved. Only the profile's own imports
 * have a row to stamp. A re-ranker trained on what people open needs what
 * they were shown and passed over, and that cannot be backfilled.
 */
export async function markJobsShown(profileId: number, jobIds: number[]): Promise<void> {
	if (!jobIds.length) return;
	await db
		.update(job_importers)
		.set({ shown_at: new Date() })
		.where(
			and(
				eq(job_importers.profile_id, profileId),
				inArray(job_importers.job_id, jobIds),
				sql`${job_importers.shown_at} IS NULL`
			)
		);
}
