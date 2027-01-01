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
 */
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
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

export interface RunTally {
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
export function verdictFor(tallies: RunTally[]): SiteRecord {
	let worked = 0;
	let failed = 0;
	let atSignIn = 0;

	for (const { status, failureKind, foundJobs, runs } of tallies) {
		if (failureKind === 'jobs_unreadable') failed += runs;
		else if (status === 'success' || (status === 'partial' && foundJobs)) worked += runs;
		else if (status === 'error') {
			const kind = toFailureKind(failureKind);
			if (kind && NOT_THE_SITE.includes(kind)) continue;
			failed += runs;
			if (kind && AUTH_SETUP_FAILURE_KINDS.includes(kind)) atSignIn += runs;
		}
	}

	const total = worked + failed;
	if (total < ENOUGH_RUNS) return { verdict: 'no_recent_runs', stopsAtSignIn: false };
	const share = worked / total;
	return {
		verdict: share >= 0.75 ? 'works' : share >= 0.3 ? 'unreliable' : 'not_working',
		stopsAtSignIn: share < 0.75 && atSignIn * 2 > failed
	};
}

/** The verdict for each of these sites. One with no runs is in the map as well. */
export async function siteRecords(platformIds: number[]): Promise<Map<number, SiteRecord>> {
	const since = new Date(Date.now() - RECORD_WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const foundJobs = sql<boolean>`coalesce(${search_task_runs.jobs_found}, 0) > 0`;
	const rows =
		platformIds.length === 0
			? []
			: await db
					.select({
						platformId: search_tasks.platform_id,
						status: search_task_runs.status,
						failureKind: search_task_runs.failure_kind,
						foundJobs,
						runs: sql<number>`count(*)::int`
					})
					.from(search_task_runs)
					.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
					.where(
						and(
							inArray(search_tasks.platform_id, platformIds),
							gte(search_task_runs.started_at, since)
						)
					)
					.groupBy(
						search_tasks.platform_id,
						search_task_runs.status,
						search_task_runs.failure_kind,
						foundJobs
					);

	return new Map(
		platformIds.map((id) => [id, verdictFor(rows.filter((row) => row.platformId === id))])
	);
}
