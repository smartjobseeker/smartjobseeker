/**
 * Writing to an import task, or starting it, only while something still holds of
 * it: that it is a draft, or that it is the search somebody approved.
 *
 * Asked before the write, the answer can be old by the time of the write. Here
 * the task's row is locked first and asked about after, in the transaction that
 * writes, so an edit and a start that meet go one after the other and the second
 * sees what the first did.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { dbDirect } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';

export type Tx = Parameters<Parameters<typeof dbDirect.transaction>[0]>[0];
export type TaskRow = typeof search_tasks.$inferSelect;

/** Null when it holds, or the sentence that says why not. */
export type TaskCondition = (task: TaskRow, tx: Tx) => string | null | Promise<string | null>;

/**
 * Lock the task until the transaction ends, and ask. The lock also keeps a run
 * from being recorded for it, whose row refers to this one.
 *
 * A condition that reads another table does so in a statement of its own, which
 * is why this is no `where` on the write: a statement that waited for the lock
 * still sees the other tables as they were before it waited.
 */
export async function lockTask(
	tx: Tx,
	taskId: number,
	condition: TaskCondition
): Promise<string | null> {
	const [task] = await tx
		.select()
		.from(search_tasks)
		.where(eq(search_tasks.id, taskId))
		.for('update');
	return task ? condition(task, tx) : 'That import task is no longer there.';
}

const UNFINISHED = ['queued', 'running', 'blocked', 'stopping'];

/**
 * The status of each run of a task that has not ended. For a caller that holds
 * the task's lock: a run is only recorded under it (queue-run.ts).
 */
export async function unfinishedRuns(tx: Tx, taskId: number): Promise<string[]> {
	const runs = await tx
		.select({ status: search_task_runs.status })
		.from(search_task_runs)
		.where(
			and(eq(search_task_runs.search_task_id, taskId), inArray(search_task_runs.status, UNFINISHED))
		);
	return runs.map((run) => run.status);
}
