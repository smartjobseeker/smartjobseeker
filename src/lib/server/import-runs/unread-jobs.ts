/**
 * Runs that opened jobs and could not read them (`import-tasks/unread-jobs.ts`):
 * counting a run's items, and finding the sites where it keeps happening. A
 * user can do little about it, so the watchdog tells the operator.
 *
 * Nothing here names a user or a search.
 */
import { and, desc, eq, gte, inArray, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	job_platforms,
	search_task_run_items,
	search_task_runs,
	search_tasks
} from '#lib/server/db/schema.ts';
import { isUnreadable, type RunItemTally } from '#lib/import-tasks/unread-jobs.ts';
import { ALREADY_IMPORTED } from './run-items.ts';

const WINDOW_DAYS = 14;

/** What became of the jobs a run opened. One the profile already had was not opened. */
export async function tallyRunItems(runId: number): Promise<RunItemTally> {
	const items = await db
		.select({ status: search_task_run_items.status, reason: search_task_run_items.status_message })
		.from(search_task_run_items)
		.where(eq(search_task_run_items.run_id, runId));
	const count = (test: (item: (typeof items)[number]) => boolean) => items.filter(test).length;
	return {
		imported: count((i) => i.status === 'completed' && i.reason !== ALREADY_IMPORTED),
		unreadable: count((i) => i.status === 'skipped' && isUnreadable(i.reason)),
		failed: count((i) => i.status === 'error')
	};
}

export interface UnreadSite {
	platformId: number;
	platformName: string;
	/** The latest runs in a row that could not read most jobs. */
	inARow: number;
}

export interface FinishedRun {
	platformId: number;
	platformName: string;
	unread: boolean;
}

/**
 * The sites whose latest run could not read most jobs.
 *
 * @param runs newest first
 */
export function sitesNotRead(runs: readonly FinishedRun[]): UnreadSite[] {
	const sites = new Map<number, UnreadSite & { over: boolean }>();
	for (const run of runs) {
		const site = sites.get(run.platformId) ?? {
			platformId: run.platformId,
			platformName: run.platformName,
			inARow: 0,
			over: false
		};
		if (!run.unread) site.over = true;
		else if (!site.over) site.inARow++;
		sites.set(run.platformId, site);
	}
	return [...sites.values()]
		.filter((site) => site.inARow > 0)
		.map(({ over: _over, ...site }) => site);
}

/** Of the sites everyone is offered: one a user added is theirs, and its name stays out of alerts. */
export async function readSitesNotRead(): Promise<UnreadSite[]> {
	const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const rows = await db
		.select({
			platformId: job_platforms.id,
			platformName: job_platforms.name,
			kind: search_task_runs.failure_kind
		})
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
		.innerJoin(job_platforms, eq(job_platforms.id, search_tasks.platform_id))
		.where(
			and(
				inArray(search_task_runs.status, ['success', 'partial']),
				gte(search_task_runs.started_at, since),
				ne(job_platforms.fetch_mode, 'feed'),
				eq(job_platforms.status, 'published')
			)
		)
		.orderBy(desc(search_task_runs.started_at), desc(search_task_runs.id));
	return sitesNotRead(
		rows.map(({ kind, ...row }) => ({ ...row, unread: kind === 'jobs_unreadable' }))
	);
}
