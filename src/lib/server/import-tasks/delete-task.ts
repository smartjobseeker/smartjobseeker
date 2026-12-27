/**
 * Deleting an import task, which takes its runs and their log along.
 *
 * Not while one of them is going: the run would read on with nobody to charge
 * for the jobs it brought in, since the charge finds its payer through the run.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { lockTask } from './task-lock.ts';

const GOING = ['running', 'blocked', 'stopping'];

/** Null when it is gone, or the sentence that says why it is not. */
export async function deleteImportTask(taskId: number): Promise<string | null> {
	return db.transaction(async (tx) => {
		const refused = await lockTask(tx, taskId, async () => {
			const [run] = await tx
				.select({ id: search_task_runs.id })
				.from(search_task_runs)
				.where(
					and(eq(search_task_runs.search_task_id, taskId), inArray(search_task_runs.status, GOING))
				)
				.limit(1);
			return run ? 'This import is running. Stop it first, then delete the task.' : null;
		});
		if (!refused) await tx.delete(search_tasks).where(eq(search_tasks.id, taskId));
		return refused;
	});
}
