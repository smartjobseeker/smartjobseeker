/**
 * Ending a run that has not started yet: out of the queue, and off the device
 * it was to run on.
 *
 * A run that waits its turn on a device has its planned moment as its start
 * (queue-run.ts), and the next run there is spaced from that. So a run that is
 * cancelled while it waits gets the moment it was cancelled as its start: the
 * same as its end, which is how `device-rate-budget.ts` knows that it never
 * opened a browser.
 */
import { and, desc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { getActiveJobForSearch, removeWaitingJob } from '#lib/server/queue/scraper-queue.ts';
import { STOPPED_NO_ACCESS } from './stop-run.ts';

/**
 * False when the task has no run waiting: none at all, or one that has started.
 *
 * A run whose job the queue has lost counts as waiting: it can never start, and
 * until it ends the task can't start another. `bullmq_job_id` tells it from one
 * whose job is about to be added.
 */
export async function cancelWaitingRun(taskId: number, reason: string): Promise<boolean> {
	const removed = await removeWaitingJob(taskId);
	if (!removed && (await getActiveJobForSearch(taskId))) return false;

	const run = await db.query.search_task_runs.findFirst({
		where: and(eq(search_task_runs.search_task_id, taskId), eq(search_task_runs.status, 'queued')),
		orderBy: desc(search_task_runs.started_at)
	});
	if (!removed && !run?.bullmq_job_id) return false;
	await endUnstartedRun(run?.id ?? null, taskId, reason);
	return true;
}

/** Record that a run ended before it began. Null when the task lost its run's row. */
export async function endUnstartedRun(
	runId: number | null,
	taskId: number,
	reason: string
): Promise<void> {
	const now = new Date();
	if (runId !== null) {
		await db
			.update(search_task_runs)
			.set({ status: 'cancelled', error_message: reason, started_at: now, finished_at: now })
			.where(eq(search_task_runs.id, runId));
	}
	await db
		.update(search_tasks)
		.set({ status: 'idle', status_message: null, date_updated: now })
		.where(eq(search_tasks.id, taskId));
}

/**
 * Cancel what this person has waiting on a device they may no longer use, which
 * would hold up its owner until each planned moment has passed.
 *
 * Best effort and never throws, as the share is gone either way.
 */
export async function cancelWaitingRunsOn(apiKeyId: number, userId: string): Promise<void> {
	try {
		const waiting = await db
			.selectDistinct({ taskId: search_task_runs.search_task_id })
			.from(search_task_runs)
			.innerJoin(search_tasks, eq(search_task_runs.search_task_id, search_tasks.id))
			.innerJoin(profiles, eq(search_tasks.profile_id, profiles.id))
			.where(
				and(
					eq(search_task_runs.api_key_id, apiKeyId),
					eq(search_task_runs.status, 'queued'),
					eq(profiles.user_id, userId)
				)
			);
		for (const { taskId } of waiting) await cancelWaitingRun(taskId, STOPPED_NO_ACCESS);
	} catch (err) {
		console.warn(`[Import] Could not cancel what waits on key ${apiKeyId}:`, err);
	}
}
