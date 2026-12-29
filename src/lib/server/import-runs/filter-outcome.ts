/**
 * Which filters the job sites' search forms would not take.
 *
 * A user can do nothing about a filter that could not be set, so it is ours to
 * hear about: every run saves what it set and what it missed, the admin's site
 * list shows the misses, and the watchdog tells the operator when a site keeps
 * missing one. From there it is fixed, or listed in the site's
 * `unsupported_filters` when the site has no such filter.
 *
 * It is kept per site and filter. Nothing here names a user or a search.
 */
import { and, desc, eq, gte, isNotNull, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import type { FilterOutcome } from '#lib/import-tasks/filter-outcome.ts';

const WINDOW_DAYS = 60;

/** The counts are over this many of the latest runs that asked for the filter. */
const LATEST_RUNS = 10;

/** Best effort: a run is not lost over its bookkeeping. */
export async function recordFilterOutcome(runId: number, outcome: FilterOutcome): Promise<void> {
	try {
		await db
			.update(search_task_runs)
			.set({ filter_outcome: outcome })
			.where(eq(search_task_runs.id, runId));
	} catch (err) {
		console.warn(
			`[import] Could not save the filter outcome of run ${runId}:`,
			err instanceof Error ? err.message : err
		);
	}
}

export interface FilterRun {
	platformId: number;
	platformName: string;
	published: boolean;
	unsupported: unknown;
	outcome: FilterOutcome | null;
	at: Date;
}

export interface FilterMiss {
	platformId: number;
	platformName: string;
	/** Offered to everyone, rather than a site one user added. */
	published: boolean;
	/** As `work_location=remote`. */
	selection: string;
	runs: number;
	missed: number;
	/** The latest runs in a row that missed it. */
	inARow: number;
	lastAt: Date;
}

function isListed(unsupported: unknown, selection: string): boolean {
	const at = selection.indexOf('=');
	const values = (unsupported as Record<string, unknown> | null)?.[selection.slice(0, at)];
	return Array.isArray(values) && values.includes(selection.slice(at + 1));
}

/**
 * The filters whose latest run missed them, most runs in a row first. One that
 * was set again since is over, and one the site is known to lack is settled.
 *
 * @param runs newest first
 */
export function summarizeMisses(runs: readonly FilterRun[]): FilterMiss[] {
	const found = new Map<string, FilterMiss & { over: boolean }>();
	const settled = new Set<string>();
	for (const run of runs) {
		const { applied = [], missed = [] } = run.outcome ?? {};
		const results = [
			...missed.map((selection) => ({ selection, miss: true })),
			...applied.map((selection) => ({ selection, miss: false }))
		];
		for (const { selection, miss } of results) {
			const key = `${run.platformId}:${selection}`;
			if (settled.has(key)) continue;
			const entry = found.get(key);
			if (!entry) {
				if (!miss || isListed(run.unsupported, selection)) {
					settled.add(key);
					continue;
				}
				found.set(key, {
					platformId: run.platformId,
					platformName: run.platformName,
					published: run.published,
					selection,
					runs: 1,
					missed: 1,
					inARow: 1,
					lastAt: run.at,
					over: false
				});
				continue;
			}
			if (entry.runs >= LATEST_RUNS) continue;
			entry.runs++;
			if (!miss) entry.over = true;
			else {
				entry.missed++;
				if (!entry.over) entry.inARow++;
			}
		}
	}
	return [...found.values()]
		.map(({ over: _over, ...miss }) => miss)
		.sort((a, b) => b.inARow - a.inARow || a.platformName.localeCompare(b.platformName));
}

/** The misses on the sites that are searched with a browser and not paused. */
export async function readFilterMisses(): Promise<FilterMiss[]> {
	const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const rows = await db
		.select({
			platformId: job_platforms.id,
			platformName: job_platforms.name,
			status: job_platforms.status,
			unsupported: job_platforms.unsupported_filters,
			outcome: search_task_runs.filter_outcome,
			at: search_task_runs.started_at
		})
		.from(search_task_runs)
		.innerJoin(search_tasks, eq(search_tasks.id, search_task_runs.search_task_id))
		.innerJoin(job_platforms, eq(job_platforms.id, search_tasks.platform_id))
		.where(
			and(
				isNotNull(search_task_runs.filter_outcome),
				gte(search_task_runs.started_at, since),
				ne(job_platforms.fetch_mode, 'feed'),
				ne(job_platforms.status, 'paused')
			)
		)
		.orderBy(desc(search_task_runs.started_at), desc(search_task_runs.id));
	return summarizeMisses(
		rows.map(({ status, ...row }) => ({ ...row, published: status === 'published' }))
	);
}
