/**
 * Putting one run of an import task in the queue: the run's row, the task's
 * status and the job, for the Run button and the scheduler alike. Whether the
 * run may start at all is the caller's to decide.
 *
 * Loaded by the worker, so nothing here may reach for SvelteKit.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { takeDemoRun } from '#lib/server/demo/run-cap.ts';
import { addScrapeJob } from '#lib/server/queue/scraper-queue.ts';
import { lockTask, type TaskCondition } from './task-lock.ts';

/** What of a task its run is made from. */
export type QueueableTask = Pick<
	typeof search_tasks.$inferSelect,
	| 'id'
	| 'platform_id'
	| 'search_term'
	| 'max_jobs'
	| 'skip_existing'
	| 'skip_first'
	| 'stop_after_duplicates'
	| 'browser_provider'
> & { job_platform: { fetch_mode: string | null } | null };

export type QueuedRun =
	| { queued: true; runId: number; jobId: string | undefined }
	| { queued: false; demoMax: number }
	| { queued: false; refused: string };

export async function queueImportRun(
	task: QueueableTask,
	run: {
		triggeredBy: 'user' | 'scheduler';
		/** Where the run starts; see `importStartUrl`. */
		searchUrl: string;
		/**
		 * The device it will execute on, for the per-device count
		 * (device-rate-budget.ts). Null when it uses none.
		 */
		apiKeyId: number | null;
		/** Set for a demo account, whose runs count against its link's limit. */
		demoUserId: string | null;
		statusMessage: string;
		/**
		 * When it may start, for a run that waits its turn on a device. Recorded as the
		 * run's start, which is what the next run on that device is spaced from and what
		 * the stale-queue check counts from.
		 */
		startAt?: Date;
		/** The task's next slot, when this run was a scheduled one. */
		nextScheduledRun?: Date;
		/** What must hold of the task at the moment its run is recorded. */
		onlyIf?: TaskCondition;
	}
): Promise<QueuedRun> {
	const isFeed = task.job_platform?.fetch_mode === 'feed';

	const recorded = await db.transaction<
		{ runId: number } | { demoMax: number } | { refused: string }
	>(async (tx) => {
		if (run.onlyIf) {
			const refused = await lockTask(tx, task.id, run.onlyIf);
			if (refused) return { refused };
		}
		// In the transaction that records the run, and last of all the checks,
		// since it counts it.
		if (run.demoUserId !== null) {
			const demo = await takeDemoRun(run.demoUserId, tx);
			if (!demo.taken) return { demoMax: demo.max };
		}
		const [created] = await tx
			.insert(search_task_runs)
			.values({
				search_task_id: task.id,
				status: 'queued',
				triggered_by: run.triggeredBy,
				api_key_id: run.apiKeyId,
				...(run.startAt ? { started_at: run.startAt } : {}),
				// The settings as they are now: the task may change while this waits.
				settings: {
					max_jobs: task.max_jobs,
					skip_existing: task.skip_existing,
					skip_first: task.skip_first,
					stop_after_duplicates: task.stop_after_duplicates ?? null,
					browser_provider: task.browser_provider,
					...(isFeed ? { fetch_mode: 'feed' } : {})
				}
			})
			.returning();
		return { runId: created.id };
	});
	if (!('runId' in recorded)) return { queued: false, ...recorded };

	await db
		.update(search_tasks)
		.set({
			status: 'queued',
			status_message: run.statusMessage,
			date_updated: new Date(),
			...(run.nextScheduledRun ? { next_scheduled_run: run.nextScheduledRun } : {})
		})
		.where(eq(search_tasks.id, task.id));

	// Routed to the desktop or the feed queue.
	const job = await addScrapeJob(
		{
			searchTaskId: task.id,
			runId: recorded.runId,
			searchUrl: run.searchUrl,
			platformId: String(task.platform_id),
			triggeredBy: run.triggeredBy,
			browserProvider: task.browser_provider,
			...(isFeed ? { fetchMode: 'feed' as const } : {}),
			...(task.search_term ? { searchTerm: task.search_term } : {})
		},
		run.startAt ? { delay: Math.max(0, run.startAt.getTime() - Date.now()) } : undefined
	);

	await db
		.update(search_task_runs)
		.set({ bullmq_job_id: job.id })
		.where(eq(search_task_runs.id, recorded.runId));

	return { queued: true, runId: recorded.runId, jobId: job.id };
}
