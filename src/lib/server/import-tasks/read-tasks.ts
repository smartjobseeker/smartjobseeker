/**
 * A profile's import tasks, and one of them with how its runs went, for a reader
 * that is not the task page.
 *
 * Every query is held to the profile: a task of another one reads as not there.
 */
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	profiles,
	search_task_run_items,
	search_task_runs,
	search_tasks
} from '#lib/server/db/schema.ts';
import type { ImportTaskBlocker } from '#lib/import-tasks/readiness.ts';
import { deviceForTask, needsDevice, taskBlockers } from './task-blockers.ts';

const RECENT_RUNS = 10;
const SAMPLE_JOBS = 15;

/** Whose profile it is. The devices and the added sites are the account's. */
export async function profileOwner(profileId: number): Promise<string | null> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { user_id: true }
	});
	return profile?.user_id ?? null;
}

const SITE_COLUMNS = {
	id: true,
	name: true,
	url: true,
	status: true,
	search_page_url: true,
	login_page_url: true,
	fetch_mode: true
} as const;

/** The profile's tasks, or the one of them. */
export async function importTaskRows(profileId: number, taskId?: number) {
	return db.query.search_tasks.findMany({
		where: and(
			eq(search_tasks.profile_id, profileId),
			taskId === undefined ? undefined : eq(search_tasks.id, taskId)
		),
		with: { job_platform: { columns: SITE_COLUMNS } },
		orderBy: desc(search_tasks.date_created)
	});
}

export type ImportTaskRow = Awaited<ReturnType<typeof importTaskRows>>[number];
export type ImportTaskState = ImportTaskRow & { blockers: ImportTaskBlocker[] };

export async function withBlockers(
	rows: ImportTaskRow[],
	userId: string
): Promise<ImportTaskState[]> {
	// Asked once per device, not once per task: each is a call to the worker.
	const connected = new Map<number | null, Promise<boolean>>();
	const hasDevice = (task: ImportTaskRow) => {
		if (!needsDevice(task)) return Promise.resolve(false);
		const known = connected.get(task.sjsbrowser_api_key);
		if (known) return known;
		const asked = deviceForTask(task, userId).then((device) => !!device);
		connected.set(task.sjsbrowser_api_key, asked);
		return asked;
	};
	return Promise.all(
		rows.map(async (task) => ({ ...task, blockers: taskBlockers(task, await hasDevice(task)) }))
	);
}

export async function readImportTasks(
	profileId: number,
	userId: string
): Promise<ImportTaskState[]> {
	return withBlockers(await importTaskRows(profileId), userId);
}

export async function readImportTask(profileId: number, userId: string, taskId: number) {
	const rows = await importTaskRows(profileId, taskId);
	if (rows.length === 0) return null;
	const [task] = await withBlockers(rows, userId);

	const runs = await db
		.select({
			id: search_task_runs.id,
			status: search_task_runs.status,
			started_at: search_task_runs.started_at,
			finished_at: search_task_runs.finished_at,
			jobs_found: search_task_runs.jobs_found,
			failure_kind: search_task_runs.failure_kind,
			error_message: search_task_runs.error_message,
			triggered_by: search_task_runs.triggered_by
		})
		.from(search_task_runs)
		.where(eq(search_task_runs.search_task_id, taskId))
		.orderBy(desc(search_task_runs.started_at))
		.limit(RECENT_RUNS);

	// The newest run that read a results page: one that failed before it got
	// there has nothing to compare with the search.
	const [latest] = await db
		.select({ runId: search_task_run_items.run_id, listed: count() })
		.from(search_task_run_items)
		.innerJoin(search_task_runs, eq(search_task_runs.id, search_task_run_items.run_id))
		.where(eq(search_task_runs.search_task_id, taskId))
		.groupBy(search_task_run_items.run_id)
		.orderBy(desc(search_task_run_items.run_id))
		.limit(1);

	const jobs = latest
		? await db
				.select({
					title: search_task_run_items.title,
					company: search_task_run_items.company,
					location: search_task_run_items.location
				})
				.from(search_task_run_items)
				.where(eq(search_task_run_items.run_id, latest.runId))
				.orderBy(asc(search_task_run_items.position))
				.limit(SAMPLE_JOBS)
		: [];

	return {
		task,
		runs,
		sample: latest ? { run_id: latest.runId, listed: latest.listed, jobs } : null
	};
}
