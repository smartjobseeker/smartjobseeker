/**
 * How a job site's imports went lately, as a word and never as a count.
 *
 * `job_platforms.success_count` and `failure_count` are totals since the site
 * was added, and they mislead: a site that stopped working two months ago still
 * looks fine, and one that was repaired looks broken. So this counts the runs of
 * a recent window.
 *
 * Those runs belong to everyone on the instance. On a small one a count would
 * tell a user what another is searching, so only the rounded answer leaves here.
 *
 * No account decides it alone (SEC-130): of each only the latest few runs count,
 * and a bad word takes failures of two, or of the one who is looking.
 */
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import {
	AUTH_SETUP_FAILURE_KINDS,
	type FailureKind,
	toFailureKind
} from '#lib/import-tasks/failure-kinds.ts';

export const RECORD_WINDOW_DAYS = 60;

/** Fewer runs than this say nothing about a site. */
const ENOUGH_RUNS = 3;

export type SiteVerdict = 'works' | 'unreliable' | 'not_working' | 'no_recent_runs';

export interface SiteRecord {
	verdict: SiteVerdict;
	/** Most of its failures were at the sign-in, which the user can do something about. */
	stopsAtSignIn: boolean;
}

/** Failures that are about somebody's device or our own servers, not the site. */
const NOT_THE_SITE: readonly FailureKind[] = [
	'device_unavailable',
	'device_browser_failed',
	'device_owner_only',
	'browser_disconnected',
	'infrastructure',
	'llm_unavailable'
];

/** How many runs of one account count, its latest. */
const RUNS_PER_ACCOUNT = 5;

export interface RunTally {
	/** Whose runs they are. */
	account: string | null;
	status: string;
	failureKind: string | null;
	foundJobs: boolean;
	runs: number;
}

/**
 * One site's verdict from its runs.
 *
 * A `partial` run that found jobs worked: it usually means one filter could not
 * be set. One that found none is left out, since "nothing new" and "could not
 * read the page" both end that way. One that could not read most jobs failed,
 * whatever it found.
 */
export function verdictFor(tallies: RunTally[], viewer: string): SiteRecord {
	let worked = 0;
	let failed = 0;
	let atSignIn = 0;
	const failedFor = new Set<string | null>();

	for (const { account, status, failureKind, foundJobs, runs } of tallies) {
		if (failureKind === 'jobs_unreadable') {
			failed += runs;
			failedFor.add(account);
		} else if (status === 'success' || (status === 'partial' && foundJobs)) worked += runs;
		else if (status === 'error') {
			const kind = toFailureKind(failureKind);
			if (kind && NOT_THE_SITE.includes(kind)) continue;
			failed += runs;
			failedFor.add(account);
			if (kind && AUTH_SETUP_FAILURE_KINDS.includes(kind)) atSignIn += runs;
		}
	}

	const total = worked + failed;
	if (total < ENOUGH_RUNS) return { verdict: 'no_recent_runs', stopsAtSignIn: false };
	const share = worked / total;
	if (share < 0.75 && failedFor.size < 2 && !failedFor.has(viewer)) {
		return { verdict: 'no_recent_runs', stopsAtSignIn: false };
	}
	return {
		verdict: share >= 0.75 ? 'works' : share >= 0.3 ? 'unreliable' : 'not_working',
		stopsAtSignIn: share < 0.75 && atSignIn * 2 > failed
	};
}

/** The verdict for each of these sites, for who is looking. One with no runs is in the map as well. */
export async function siteRecords(
	platformIds: number[],
	viewer: string
): Promise<Map<number, SiteRecord>> {
	const since = new Date(Date.now() - RECORD_WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const recent = db
		.select({
			platformId: search_tasks.platform_id,
			account: profiles.user_id,
			status: search_task_runs.status,
			failureKind: search_task_runs.failure_kind,
			foundJobs: sql<boolean>`coalesce(${search_task_runs.jobs_found}, 0) > 0`.as('found_jobs'),
			nth: sql<number>`row_number() over (
				partition by ${search_tasks.platform_id}, ${profiles.user_id}
				order by ${search_task_runs.started_at} desc
			)`.as('nth')
		})
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.where(
			and(inArray(search_tasks.platform_id, platformIds), gte(search_task_runs.started_at, since))
		)
		.as('recent');
	const rows =
		platformIds.length === 0
			? []
			: await db
					.select({
						platformId: recent.platformId,
						account: recent.account,
						status: recent.status,
						failureKind: recent.failureKind,
						foundJobs: recent.foundJobs,
						runs: sql<number>`count(*)::int`
					})
					.from(recent)
					.where(lte(recent.nth, RUNS_PER_ACCOUNT))
					.groupBy(
						recent.platformId,
						recent.account,
						recent.status,
						recent.failureKind,
						recent.foundJobs
					);

	return new Map(
		platformIds.map((id) => [
			id,
			verdictFor(
				rows.filter((row) => row.platformId === id),
				viewer
			)
		])
	);
}
