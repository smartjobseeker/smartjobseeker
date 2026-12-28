/**
 * Keeping search-task runs honest when something outside the run ends it: a
 * job that threw past the run's own handling, a stop nobody finished, a job
 * lost from Redis, a worker restart. Each writes the run, its open items and
 * its task, so the task page never shows a run that is going nowhere.
 *
 * The cancel checker is here too: the run's status in the database is how a
 * person stops it, and this is what turns that into a cancelled BullMQ job.
 */
import type { Job, Worker } from 'bullmq';
import { and, dbDirect as db, eq, inArray, lt } from '#lib/server/db/index.ts';
import {
	jobs as jobsTable,
	search_task_run_items,
	search_task_runs,
	search_tasks
} from '#lib/server/db/schema.ts';
import { evaluateAuthBlock } from '#lib/server/import-tasks/auth-block.ts';
import { STOP_TIMED_OUT, stoppedMessage } from '#lib/server/import-tasks/stop-run.ts';
import { getDesktopQueue, getFeedQueue } from '#lib/server/queue/scraper-queue.ts';
import type { StatusUpdate } from '#lib/server/import-runs/run-status.ts';
import { INTERRUPTED_TOO_OFTEN, restartVerdict, stalledTooOften } from './restart-recovery.ts';
import { queuedRunVerdict } from './stale-queued.ts';
import type { WorkerRuntime } from './runtime.ts';

/** What the run queues carry: one run of one search task. */
export interface RunJobData {
	searchTaskId: number;
	runId: number;
	searchUrl: string;
	platformId: string;
	useVision?: boolean;
	searchTerm?: string;
	triggeredBy: 'user' | 'scheduler' | 'scraper-agent';
	browserProvider?: string | null;
	fetchMode?: 'browser' | 'feed' | null;
}

export interface RunJobResult {
	jobsProcessed: number;
}

/** The runs a worker has in hand, by BullMQ job id, for the cancel checker. */
export type ActiveRuns = Map<string, { runId: number; jobId: string }>;

/**
 * Settle a run whose job failed: the path for a run that threw past its own
 * handling. `classify` turns the error into the run's status; each kind of
 * run knows its own failures.
 */
export async function handleRunJobFailed(
	job: Job<RunJobData> | undefined,
	error: Error,
	classify: (error: Error) => Pick<StatusUpdate, 'failure_kind'>
): Promise<void> {
	if (!job?.data.runId) return;
	try {
		const run = await db.query.search_task_runs.findFirst({
			where: eq(search_task_runs.id, job.data.runId),
			columns: { status: true, search_task_id: true }
		});

		if (!run || ['error', 'cancelled', 'partial', 'success'].includes(run.status)) {
			return; // Already in a terminal state
		}

		// If the run was being stopped, transition to "cancelled" instead of "error"
		const isCancellation = run.status === 'stopping';
		const newStatus = isCancellation ? 'cancelled' : 'error';
		// Classify the raw error the way the run itself would. Without this the
		// crash path would leave `failure_kind` null and a task that only ever
		// dies here would never be diagnosable.
		// A worker that kept dying says nothing about the task, so that is ours.
		const interrupted = stalledTooOften(error);
		const classified = isCancellation
			? null
			: interrupted
				? { failure_kind: 'infrastructure' as const }
				: classify(error);
		const statusMessage = isCancellation
			? await stoppedMessage(job.data.runId, 'Stopped by user')
			: interrupted
				? INTERRUPTED_TOO_OFTEN
				: error.message.slice(0, 255);

		await db
			.update(search_task_runs)
			.set({
				status: newStatus,
				error_message: statusMessage,
				failure_kind: classified?.failure_kind ?? null,
				finished_at: new Date()
			})
			.where(eq(search_task_runs.id, job.data.runId));

		// Nothing comes back to the items that were still open
		if (isCancellation || interrupted) {
			await db
				.update(search_task_run_items)
				.set({ status: 'cancelled' })
				.where(
					and(
						eq(search_task_run_items.run_id, job.data.runId),
						inArray(search_task_run_items.status, ['pending', 'processing'])
					)
				);
		}

		// Also update the parent search_tasks status so it doesn't stay stuck
		await db
			.update(search_tasks)
			.set({
				status: isCancellation ? 'idle' : 'error',
				status_message: statusMessage,
				date_updated: new Date()
			})
			.where(eq(search_tasks.id, run.search_task_id));

		if (!isCancellation) {
			// Same housekeeping a run does on its own terminal updates — needed
			// here too, because a run that crashes never reaches it. Its own
			// try/catch: the run's status is already written by this point, so a
			// failure here is not a failure to update it, and reporting it as one
			// would send the next reader of this log the wrong way.
			try {
				await evaluateAuthBlock(run.search_task_id);
			} catch (err) {
				console.warn(
					`[Run] Auth-block check failed for task ${run.search_task_id}:`,
					err instanceof Error ? err.message : err
				);
			}
		}
	} catch (dbError) {
		console.error('[Run] Failed to update run status:', dbError);
	}
}

// ============================================================================
// Stopping Run Recovery
// ============================================================================

const STOPPING_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes
const STOPPING_CHECK_INTERVAL_MS = 60 * 1000; // check every 60s

/**
 * Auto-finalize runs stuck in "stopping" state for too long.
 *
 * Normal stop flow: the cancel checker (5s poll) detects "stopping" and stops
 * the job. If that fails (e.g. worker was busy, race condition), this periodic
 * check catches it within ~60s and force-cancels the run.
 */
export async function recoverStoppingRuns(): Promise<void> {
	try {
		const stoppingRuns = await db.query.search_task_runs.findMany({
			where: eq(search_task_runs.status, 'stopping'),
			with: {
				search_task: {
					columns: { id: true, date_updated: true }
				}
			}
		});
		// Counted from the stop, which its task has as its last change: from the
		// start of the run, any import over two minutes old was ended here before
		// its worker had seen the stop (SEC-023).
		const longAgo = Date.now() - STOPPING_TIMEOUT_MS;
		const stuckStoppingRuns = stoppingRuns.filter(
			(run) => (run.search_task?.date_updated ?? run.started_at).getTime() < longAgo
		);

		for (const run of stuckStoppingRuns) {
			console.log(
				`⚠️  Auto-recovering stuck stopping run ${run.id} (search task ${run.search_task_id})`
			);

			const message = await stoppedMessage(run.id, STOP_TIMED_OUT);
			await db
				.update(search_task_runs)
				.set({
					status: 'cancelled',
					error_message: message,
					finished_at: new Date()
				})
				.where(eq(search_task_runs.id, run.id));

			await db
				.update(search_task_run_items)
				.set({ status: 'cancelled' })
				.where(
					and(
						eq(search_task_run_items.run_id, run.id),
						inArray(search_task_run_items.status, ['pending', 'processing'])
					)
				);

			if (run.search_task) {
				await db
					.update(search_tasks)
					.set({
						status: 'idle',
						status_message: message,
						date_updated: new Date()
					})
					.where(eq(search_tasks.id, run.search_task.id));
			}
		}
	} catch (err) {
		console.error('❌ Error in stopping run recovery:', err);
	}
}

export async function startStoppingCheck(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Stopping run recovery',
		intervalMs: STOPPING_CHECK_INTERVAL_MS,
		run: recoverStoppingRuns
	});
}

// ============================================================================
// Stale Queued Run Recovery
// ============================================================================

const QUEUED_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const QUEUED_CHECK_INTERVAL_MS = 5 * 60 * 1000; // check every 5 min

/** Runs the last check found pending on an idle queue; a second sighting cancels. */
let queuedRunsSeenIdle = new Set<number>();

/** The queue a run's job was routed to (same rule as addScrapeJob). */
function queueOfRun(run: { settings: unknown }) {
	const settings = run.settings as { fetch_mode?: string | null } | null;
	return settings?.fetch_mode === 'feed' ? getFeedQueue() : getDesktopQueue();
}

/**
 * Auto-cancel runs stuck in "queued" state with no path to ever execute.
 *
 * A run is created as "queued" and only flips to "running" when a BullMQ worker
 * picks its job off the Redis queue. If the job is lost from Redis (e.g. Redis
 * restart/flush) or routed to a queue with no consumer (e.g. a browser import
 * with no device connected, or on an install that has no browser import at
 * all), the run sits "queued" forever — the only thing that would otherwise
 * clear it is a full worker restart (recoverStaleRuns). This periodic sweep
 * closes that gap while the worker is up.
 *
 * To avoid cancelling legitimately-backlogged runs (followers can wait a while
 * behind a long import: queue slots are limited, and a run whose device is busy
 * sits delayed until its device frees up), we only cancel when the BullMQ job is
 * genuinely not going to run:
 *   - the job is gone from Redis, or in a terminal/unknown state, OR
 *   - the job is still waiting, no worker has looked at it lately, and nothing
 *     was active on its queue on two checks in a row (see `queuedRunVerdict`).
 * A job that is "active" (worker processing it; DB just lagging) is left alone.
 */
export async function recoverStaleQueuedRuns(): Promise<void> {
	try {
		const staleQueuedRuns = await db.query.search_task_runs.findMany({
			where: and(
				eq(search_task_runs.status, 'queued'),
				lt(search_task_runs.started_at, new Date(Date.now() - QUEUED_TIMEOUT_MS))
			),
			with: {
				search_task: {
					columns: { id: true }
				}
			}
		});

		if (staleQueuedRuns.length === 0) return;

		// Point-in-time: is either queue currently draining? If a queue has an active
		// job, runs waiting behind it are legit backlog, not stuck.
		const desktop = getDesktopQueue();
		const feed = getFeedQueue();
		const [desktopActive, feedActive] = await Promise.all([
			desktop.getActiveCount(),
			feed.getActiveCount()
		]);

		const stillIdle = new Set<number>();
		for (const run of staleQueuedRuns) {
			const queue = queueOfRun(run);
			const queueActive = queue === feed ? feedActive : desktopActive;

			const job = run.bullmq_job_id ? await queue.getJob(run.bullmq_job_id) : null;
			const state = job ? await job.getState() : 'missing';

			const verdict = queuedRunVerdict({
				state,
				queueActive,
				pickedUpAgoMs: job?.processedOn ? Date.now() - job.processedOn : null,
				seenIdleBefore: queuedRunsSeenIdle.has(run.id)
			});
			if (verdict === 'watch') stillIdle.add(run.id);
			if (verdict !== 'cancel') continue;

			console.log(
				`⚠️  Auto-cancelling stuck queued run ${run.id} (search task ${run.search_task_id}, job ${run.bullmq_job_id ?? 'none'}, state ${state})`
			);

			// Drop the orphaned BullMQ job if it's still lingering in Redis.
			if (job) {
				try {
					await job.remove();
				} catch {
					// Job may have moved/been removed concurrently — non-fatal.
				}
			}

			await db
				.update(search_task_runs)
				.set({
					status: 'cancelled',
					error_message: 'Stuck in queue (no worker pickup)',
					finished_at: new Date()
				})
				.where(eq(search_task_runs.id, run.id));

			await db
				.update(search_task_run_items)
				.set({ status: 'cancelled' })
				.where(
					and(
						eq(search_task_run_items.run_id, run.id),
						inArray(search_task_run_items.status, ['pending', 'processing'])
					)
				);

			if (run.search_task) {
				await db
					.update(search_tasks)
					.set({
						status: 'idle',
						status_message: 'Cancelled — was stuck in queue',
						date_updated: new Date()
					})
					.where(eq(search_tasks.id, run.search_task.id));
			}
		}
		queuedRunsSeenIdle = stillIdle;
	} catch (err) {
		console.error('❌ Error in stale queued run recovery:', err);
	}
}

export async function startQueuedCheck(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Stale queued run recovery',
		intervalMs: QUEUED_CHECK_INTERVAL_MS,
		run: recoverStaleQueuedRuns
	});
}

// ============================================================================
// Recovery at startup
// ============================================================================

/**
 * Settle the runs a previous worker left unfinished (container restart, OOM
 * kill, deploy), before any job is processed.
 *
 * The run's BullMQ job decides (`restartVerdict`): a run whose job will still
 * run goes back to `queued` and resumes under the same run id; a run whose
 * job is gone, or that the user was stopping, is cancelled. Every such run
 * used to be marked cancelled while its job stayed in Redis and ran anyway.
 */
export async function recoverStaleRuns(): Promise<void> {
	console.log('🔍 Checking for stale runs from previous worker crash...');

	// Find all runs that are still marked as running/queued/stopping
	const staleRuns = await db.query.search_task_runs.findMany({
		where: inArray(search_task_runs.status, ['running', 'queued', 'blocked', 'stopping']),
		with: {
			search_task: {
				columns: { id: true, status: true }
			}
		}
	});

	if (staleRuns.length === 0) {
		console.log('✅ No stale runs found');
	} else {
		console.log(`⚠️  Found ${staleRuns.length} stale run(s), recovering...`);
	}

	for (const run of staleRuns) {
		try {
			const job = run.bullmq_job_id ? await queueOfRun(run).getJob(run.bullmq_job_id) : null;
			const jobState = job ? await job.getState() : 'missing';
			const resume = restartVerdict({ status: run.status, jobState }) === 'resume';

			if (!resume && job) {
				// A job the dead worker held stays locked until the lock runs out and
				// cannot be removed before that; the cancel checker stops it when it
				// starts, since the run reads cancelled by then.
				await job.remove().catch(() => {});
			}

			// A restart is an interruption, not an error.
			await db
				.update(search_task_runs)
				.set(
					resume
						? { status: 'queued', error_message: null }
						: { status: 'cancelled', error_message: 'Worker restarted', finished_at: new Date() }
				)
				.where(eq(search_task_runs.id, run.id));

			// The interrupted attempt's open items are over either way. A resumed
			// run starts from the top and numbers its own from 1 again, and items
			// are addressed by run and position, so any left here would be filled
			// in along with them and every job show twice.
			const openItems = and(
				eq(search_task_run_items.run_id, run.id),
				inArray(search_task_run_items.status, ['processing', 'pending'])
			);
			if (resume) await db.delete(search_task_run_items).where(openItems);
			else await db.update(search_task_run_items).set({ status: 'cancelled' }).where(openItems);

			if (run.search_task) {
				await db
					.update(search_tasks)
					.set(
						resume
							? { status: 'queued', status_message: 'Resuming after a worker restart' }
							: { status: 'cancelled', status_message: 'Worker restarted' }
					)
					.where(eq(search_tasks.id, run.search_task.id));
			}

			console.log(
				`   ✅ ${resume ? 'Resuming' : 'Cancelled'} run ${run.id} (search ${run.search_task_id}, was ${run.status}, job ${jobState})`
			);
		} catch (err) {
			console.error(`   ❌ Failed to recover run ${run.id}:`, err);
		}
	}

	// Also recover any jobs stuck in rescraping state
	const staleRescrapes = await db.query.jobs.findMany({
		where: inArray(jobsTable.rescrape_status, ['scraping', 'queued']),
		columns: { id: true, title: true, rescrape_status: true }
	});

	if (staleRescrapes.length > 0) {
		console.log(`⚠️  Found ${staleRescrapes.length} stale rescrape(s), recovering...`);
		for (const job of staleRescrapes) {
			try {
				await db
					.update(jobsTable)
					.set({
						rescrape_status: 'idle',
						rescrape_message: 'Worker restarted - rescrape cancelled'
					})
					.where(eq(jobsTable.id, job.id));
				console.log(`   ✅ Recovered rescrape for job ${job.id}`);
			} catch (err) {
				console.error(`   ❌ Failed to recover rescrape for job ${job.id}:`, err);
			}
		}
	}

	console.log('✅ Stale run recovery complete');
}

// ============================================================================
// Cancel checker
// ============================================================================

/** A run worker the cancel checker watches, with the runs it has in hand. */
export interface WatchedRunWorker {
	worker: Pick<Worker, 'cancelJob'>;
	active: ActiveRuns;
}

/**
 * One pass of the cancel checker: for every run a watched worker has in hand,
 * whose run a person stopped (`stopping`) or that was cancelled, cancel its
 * BullMQ job, which aborts the run's signal. Each job is cancelled once; an id
 * leaves `cancelled` when the job is no longer active, so nothing grows.
 */
export function cancelChecker(watched: WatchedRunWorker[]): () => Promise<void> {
	const cancelled = watched.map(() => new Set<string>());
	return async () => {
		for (const [i, { worker, active }] of watched.entries()) {
			const done = cancelled[i];
			for (const id of done) {
				if (!active.has(id)) done.delete(id);
			}
			for (const activeJob of active.values()) {
				if (done.has(activeJob.jobId)) continue;
				try {
					const run = await db.query.search_task_runs.findFirst({
						where: eq(search_task_runs.id, activeJob.runId),
						columns: { status: true }
					});
					if (run && (run.status === 'cancelled' || run.status === 'stopping')) {
						console.log(
							`[Cancel Checker] Stop detected for run ${activeJob.runId} (status: ${run.status}), cancelling job ${activeJob.jobId}`
						);
						done.add(activeJob.jobId);
						worker.cancelJob(activeJob.jobId);
					}
				} catch (err) {
					// DB lookup failed — log so cancellation issues aren't invisible
					console.warn(`[Cancel Checker] Failed to check run ${activeJob.runId} status:`, err);
				}
			}
		}
	};
}
