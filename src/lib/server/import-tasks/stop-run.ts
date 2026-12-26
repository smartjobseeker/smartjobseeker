/**
 * Asking a running import to stop: the person themselves ("Stop" on their
 * import), or the owner of the device it runs on, who takes the browser back.
 *
 * A run is asked and not ended here. The worker sees `stopping`, aborts the
 * scrape and writes the final `cancelled`, so what was imported stays and the
 * run counts as stopped, not as failed.
 */

import { and, eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';

/** What the person whose import it was reads on it. */
export const STOPPED_BY_DEVICE_OWNER = "Stopped: the device's owner took the browser back";

/** Ask a run to stop. False when it was not running any more. */
export async function requestRunStop(runId: number, reason?: string): Promise<boolean> {
	const [run] = await db
		.update(search_task_runs)
		.set({ status: 'stopping', ...(reason && { error_message: reason }) })
		.where(
			and(eq(search_task_runs.id, runId), inArray(search_task_runs.status, ['running', 'blocked']))
		)
		.returning({ taskId: search_task_runs.search_task_id });
	if (!run) return false;

	await db
		.update(search_tasks)
		.set({ status: 'stopping', status_message: 'Stopping...', date_updated: new Date() })
		.where(eq(search_tasks.id, run.taskId));
	return true;
}

/** What a run that has now stopped says: why, when somebody else stopped it. */
export async function stoppedMessage(runId: number, byUser: string): Promise<string> {
	const run = await db.query.search_task_runs.findFirst({
		where: eq(search_task_runs.id, runId),
		columns: { error_message: true }
	});
	return run?.error_message === STOPPED_BY_DEVICE_OWNER ? STOPPED_BY_DEVICE_OWNER : byUser;
}
