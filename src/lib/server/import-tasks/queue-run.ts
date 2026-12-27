/**
 * Putting one run of an import task in the queue: the run's row, the task's
 * status and the job, for the Run button and the scheduler alike. Whether the
 * run may start at all is the caller's to decide.
 *
 * Loaded by the worker, so nothing here may reach for SvelteKit.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import {
	checkDeviceRateBudget,
	lockDeviceRuns,
	type RateBudgetResult,
	recordDeviceRun
} from '#lib/server/device-rate-budget.ts';
import { takeDemoRun } from '#lib/server/demo/run-cap.ts';
import { addScrapeJob } from '#lib/server/queue/scraper-queue.ts';
import { endUnstartedRun } from './cancel-waiting.ts';
import { lockTask, type TaskCondition, unfinishedRuns } from './task-lock.ts';

/** Who a run on a device is counted for (device-rate-budget.ts). */
export interface DevicePace {
	requesterId: string;
	isShared: boolean;
	/**
	 * Take the device's next turn when it ran an import moments ago, instead of
	 * being refused. The daily limits still refuse.
	 */
	mayWait?: boolean;
}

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
	| 'sjsbrowser_api_key'
> & { job_platform: { fetch_mode: string | null } | null };

export type QueuedRun =
	| {
			queued: true;
			runId: number;
			jobId: string | undefined;
			/** Set when it waits for its device: the moment it may start. */
			startAt?: Date;
	  }
	| { queued: false; demoMax: number }
	| { queued: false; budget: RateBudgetResult }
	| { queued: false; refused: string }
	/** The task has a run that has not ended, and gets no second one. */
	| { queued: false; unfinished: 'waiting' | 'running' | 'stopping' };

const DEVICE_CHANGED = 'It was set to another device just now. Try again.';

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
		/** Hold it to its device's limits. Left out for staff, and without a device. */
		pace?: DevicePace;
		/** The task's next slot, when this run was a scheduled one. */
		nextScheduledRun?: Date;
		/** What must hold of the task at the moment its run is recorded. */
		onlyIf?: TaskCondition;
	}
): Promise<QueuedRun> {
	const isFeed = task.job_platform?.fetch_mode === 'feed';

	const recorded = await db.transaction<
		| { runId: number; startAt?: Date }
		| { demoMax: number }
		| { budget: RateBudgetResult }
		| { refused: string }
		| { unfinished: 'waiting' | 'running' | 'stopping' }
	>(async (tx) => {
		// The device before the task, for every run: two starts of one task that lock
		// them in a different order wait for each other. Staff's runs too: they are
		// counted for whoever comes next.
		if (run.apiKeyId !== null) await lockDeviceRuns(tx, run.apiKeyId);
		// The task always, also without a device: the caller asked whether it has a run
		// before this one had the lock, and so did every other start sent with it
		// (SEC-061).
		const refused = await lockTask(tx, task.id, async (now) => {
			// The device was picked from the task as the caller read it, and the run is
			// counted on that one (SEC-075).
			if (now.sjsbrowser_api_key !== task.sjsbrowser_api_key) return DEVICE_CHANGED;
			return (await run.onlyIf?.(now, tx)) ?? null;
		});
		if (refused) return { refused };
		const unfinished = await unfinishedRuns(tx, task.id);
		if (unfinished.length > 0) {
			if (unfinished.includes('stopping')) return { unfinished: 'stopping' };
			return { unfinished: unfinished.every((s) => s === 'queued') ? 'waiting' : 'running' };
		}
		// When it may start, for a run that waits its turn. Recorded as the run's
		// start, which is what the next run on the device is spaced from and what the
		// stale-queue check counts from.
		let startAt: Date | undefined;
		if (run.apiKeyId !== null && run.pace) {
			const { mayWait, ...requester } = run.pace;
			const budget = await checkDeviceRateBudget({ apiKeyId: run.apiKeyId, ...requester }, tx);
			if (mayWait && budget.reason === 'device_spacing') startAt = budget.nextAt;
			if (!budget.allowed && !startAt) return { budget };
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
				...(startAt ? { started_at: startAt } : {}),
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
		if (run.apiKeyId !== null) {
			const [profile] = await tx
				.select({ userId: profiles.user_id })
				.from(search_tasks)
				.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
				.where(eq(search_tasks.id, task.id));
			await recordDeviceRun(tx, {
				apiKeyId: run.apiKeyId,
				userId: profile?.userId ?? null,
				runId: created.id,
				startedAt: created.started_at
			});
		}
		return { runId: created.id, startAt };
	});
	if (!('runId' in recorded)) return { queued: false, ...recorded };
	const { runId, startAt } = recorded;

	await db
		.update(search_tasks)
		.set({
			status: 'queued',
			status_message: startAt ? 'Waiting its turn on the device' : run.statusMessage,
			date_updated: new Date(),
			...(run.nextScheduledRun ? { next_scheduled_run: run.nextScheduledRun } : {})
		})
		.where(eq(search_tasks.id, task.id));

	// Routed to the desktop or the feed queue.
	const job = await addScrapeJob(
		{
			searchTaskId: task.id,
			runId,
			searchUrl: run.searchUrl,
			platformId: String(task.platform_id),
			triggeredBy: run.triggeredBy,
			browserProvider: task.browser_provider,
			...(isFeed ? { fetchMode: 'feed' as const } : {}),
			...(task.search_term ? { searchTerm: task.search_term } : {})
		},
		startAt ? { delay: Math.max(0, startAt.getTime() - Date.now()) } : undefined
	).catch(async (err) => {
		// Nothing will ever run it, and a run that has not ended keeps the task from
		// starting again.
		await endUnstartedRun(runId, task.id, 'Could not be queued');
		throw err;
	});

	await db
		.update(search_task_runs)
		.set({ bullmq_job_id: job.id })
		.where(eq(search_task_runs.id, runId));

	return { queued: true, runId, jobId: job.id, ...(startAt ? { startAt } : {}) };
}
