/**
 * Deleting an import task, which takes its runs and their log along.
 *
 * Not while one of them is going: the run would read on with nobody to charge
 * for the jobs it brought in, since the charge finds its payer through the run.
 */
import { and, eq, gt, inArray, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { MAY_STILL_RUN } from './stop-run.ts';
import { lockTask, type Tx } from './task-lock.ts';

const GOING = ['running', 'blocked', 'stopping'];
/**
 * A stop that was forced or timed out writes the end before the worker knows of
 * it. The worker ends and charges it within seconds. One that never does was
 * stuck, and does not keep the task.
 */
const FORCED_MS = 2 * 60 * 1000;

/** Whether any of these tasks has a run going. Asked with the tasks locked. */
export async function runGoing(tx: Tx, taskIds: number[]): Promise<'running' | 'stopping' | null> {
	if (taskIds.length === 0) return null;
	const [run] = await tx
		.select({ status: search_task_runs.status })
		.from(search_task_runs)
		.where(
			and(
				inArray(search_task_runs.search_task_id, taskIds),
				or(
					inArray(search_task_runs.status, GOING),
					and(
						eq(search_task_runs.status, 'cancelled'),
						inArray(search_task_runs.error_message, MAY_STILL_RUN),
						gt(search_task_runs.finished_at, new Date(Date.now() - FORCED_MS))
					)
				)
			)
		)
		.limit(1);
	if (!run) return null;
	return run.status === 'running' || run.status === 'blocked' ? 'running' : 'stopping';
}

/** Null when it is gone, or the sentence that says why it is not. */
export async function deleteImportTask(taskId: number): Promise<string | null> {
	return db.transaction(async (tx) => {
		const refused = await lockTask(tx, taskId, async () => {
			const going = await runGoing(tx, [taskId]);
			if (!going) return null;
			return going === 'running'
				? 'This import is running. Stop it first, then delete the task.'
				: 'This import is still stopping. Try again in a minute.';
		});
		if (!refused) await tx.delete(search_tasks).where(eq(search_tasks.id, taskId));
		return refused;
	});
}
