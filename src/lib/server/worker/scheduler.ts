/**
 * The import task scheduler: every minute, queue a run for each search task
 * whose next scheduled run is due, after the same account, credit and device
 * checks a person pressing Run goes through, and move the task to its next
 * slot.
 */
import { and, dbDirect as db, eq, isNotNull, lte, notInArray } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks, users } from '#lib/server/db/schema.ts';
import { describeSpendBlock, getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import { getBalance } from '#lib/server/billing/credits.ts';
import { checkDemoRunCap } from '#lib/server/demo/run-cap.ts';
import { PLATFORM_PAUSED } from '#lib/job-platforms/taxonomy.ts';
import {
	addScrapeJob,
	getActiveJobForSearch,
	getWaitingJobForSearch
} from '#lib/server/queue/scraper-queue.ts';
import { notifyOutOfCredits } from './out-of-credits-notice.ts';
import { calculateNextScheduledRun } from './scheduling.ts';
import type { WorkerRuntime } from './runtime.ts';

const SCHEDULER_INTERVAL_SECONDS = parseInt(process.env.SJS_SCHEDULER_INTERVAL_SECONDS || '60', 10);

/** A due task, as the scheduler loads it. */
export type ScheduledTask = NonNullable<Awaited<ReturnType<typeof loadDueTasks>>>[number];

/**
 * Whether a browser import may start on its device now, and on which one:
 * `go` with the device, `wait` for a moment, `defer` to the task's next slot,
 * or `skip` this cycle (the check itself failed).
 */
export type DeviceGateResult =
	| { action: 'go'; apiKeyId: number | null }
	| { action: 'wait' }
	| { action: 'defer' }
	| { action: 'skip' };

export interface SchedulerOptions {
	/**
	 * The device check for a browser import. Not called for a feed run. An
	 * install with no browser import has none, and its browser tasks queue
	 * as they are (and the stale-queue recovery settles them).
	 */
	deviceGate?: (task: ScheduledTask, userId: string) => Promise<DeviceGateResult>;
}

function loadDueTasks() {
	return db.query.search_tasks.findMany({
		where: and(
			eq(search_tasks.is_active, true),
			isNotNull(search_tasks.schedule_interval_hours),
			lte(search_tasks.next_scheduled_run, new Date()),
			notInArray(search_tasks.status, ['running', 'queued', 'blocked', 'stopping'])
		),
		with: {
			profile: true,
			job_platform: true
		}
	});
}

/**
 * How many runs a demo account's link allows, when it has had them all; else
 * null. The run endpoint refuses the Run button on the same count, and a
 * visitor can set a schedule, which would otherwise go on without it.
 */
async function demoRunsUsedUp(userId: string): Promise<number | null> {
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { is_demo: true }
	});
	if (!user?.is_demo) return null;
	const cap = await checkDemoRunCap(userId);
	return cap.allowed ? null : cap.max;
}

/**
 * Push a due task to its next slot instead of leaving it due.
 *
 * Shared by the "not now" gates in the cycle below, so the timezone
 * precedence (the user's setting, then the profile's location, then the
 * browser's, then UTC) lives in one place. Without it a skipped task stays due
 * and is re-evaluated every 60 seconds, which is a log line a minute per task.
 */
async function deferScheduledTask(task: {
	id: number;
	schedule_interval_hours: number | null;
	schedule_preferred_hour: number | null;
	profile: {
		user_id: string | null;
		location_timezone: string | null;
		browser_timezone: string | null;
	} | null;
}): Promise<void> {
	const userRecord = task.profile?.user_id
		? await db.query.users.findFirst({
				where: eq(users.id, task.profile.user_id),
				columns: { timezone: true }
			})
		: null;
	const tz =
		userRecord?.timezone ||
		task.profile?.location_timezone ||
		task.profile?.browser_timezone ||
		'UTC';
	await db
		.update(search_tasks)
		.set({
			next_scheduled_run: calculateNextScheduledRun(
				task.schedule_interval_hours ?? 24,
				task.schedule_preferred_hour ?? 9,
				tz
			)
		})
		.where(eq(search_tasks.id, task.id));
}

async function runSchedulerCycle(rt: WorkerRuntime, options: SchedulerOptions): Promise<void> {
	try {
		const dueTasks = await loadDueTasks();

		if (dueTasks.length === 0) return;

		console.log(`\n📅 [Scheduler] Found ${dueTasks.length} task(s) due for scheduled run`);

		for (const searchTask of dueTasks) {
			if (!rt.isRunning()) break;

			if (!searchTask.platform_id) {
				console.log(`⏭️  [Scheduler] Skipping task ${searchTask.id}: missing platform`);
				continue;
			}

			// A paused platform is a board we stopped reading (Dribbble, over its
			// terms); the task page shows the same blocker. Deferred so it is not
			// picked up again every cycle.
			if (searchTask.job_platform?.status === PLATFORM_PAUSED) {
				console.log(
					`⏭️  [Scheduler] Skipping task ${searchTask.id}: platform ${searchTask.job_platform.name} is paused`
				);
				await deferScheduledTask(searchTask);
				continue;
			}

			// Where the scraper starts, in precedence order: the task's own
			// search_url (a URL the user pasted, which wins over any form-fill), the
			// platform's search_page_url (driven by the form-fill flow), else the
			// platform's base url — curated-listing sites have no search entry page
			// because their landing page *is* the job list. Mirrors the run endpoint
			// and computeImportTaskBlockers; change all three together.
			const effectiveSearchUrl =
				searchTask.search_url ||
				searchTask.job_platform?.search_page_url ||
				searchTask.job_platform?.url;
			if (!effectiveSearchUrl) {
				console.log(
					`⏭️  [Scheduler] Skipping task ${searchTask.id}: no search_url on task and no URL on platform`
				);
				continue;
			}

			if (!searchTask.profile?.user_id) {
				console.log(
					`⏭️  [Scheduler] Skipping task ${searchTask.id}: profile has no user_id (orphaned)`
				);
				continue;
			}
			const userId = searchTask.profile.user_id;

			// Check no existing BullMQ job
			const [activeJob, waitingJob] = await Promise.all([
				getActiveJobForSearch(searchTask.id),
				getWaitingJobForSearch(searchTask.id)
			]);
			if (activeJob || waitingJob) {
				console.log(`⏭️  [Scheduler] Skipping task ${searchTask.id}: already in queue`);
				continue;
			}

			// Two gates, answering different questions. Eligibility is the ACCOUNT:
			// an expired demo, a signup awaiting approval, a pending erasure. It is
			// asked first because a scheduled run spends browser time and
			// vacancy-extraction tokens, and the balance check below never catches
			// any of those three — an account nobody can reach usually still has
			// credits sitting in it. A scheduled run is background work, so the idle
			// rule applies as well: a saved search stops running for an account nobody
			// has used for a month, and picks up at its next slot after a visit.
			try {
				const eligibility = await getSpendEligibility(userId, { background: true });
				if (!eligibility.allowed) {
					console.log(
						`⏭️  [Scheduler] Skipping task ${searchTask.id}: ${describeSpendBlock(eligibility.reason)}`
					);
					await deferScheduledTask(searchTask);
					continue;
				}

				const demoLimit = await demoRunsUsedUp(userId);
				if (demoLimit !== null) {
					console.log(
						`⏭️  [Scheduler] Skipping task ${searchTask.id}: demo has used its ${demoLimit} import runs`
					);
					await deferScheduledTask(searchTask);
					continue;
				}

				const balance = await getBalance(userId);
				if (balance.available < 15) {
					console.log(
						`⏭️  [Scheduler] Skipping task ${searchTask.id}: insufficient credits (${balance.available} available)`
					);
					await notifyOutOfCredits(userId, balance);
					await deferScheduledTask(searchTask);
					continue;
				}
			} catch {
				continue;
			}

			// The device this run will use, and its rate budget: the same one the
			// run endpoint applies when a person presses Run. A feed run uses no
			// device. Without a gate (an install with no browser import) there is
			// nothing to check.
			let deviceApiKeyId: number | null = null;
			if (searchTask.job_platform?.fetch_mode !== 'feed' && options.deviceGate) {
				const gate = await options.deviceGate(searchTask, userId);
				if (gate.action === 'wait' || gate.action === 'skip') continue;
				if (gate.action === 'defer') {
					await deferScheduledTask(searchTask);
					continue;
				}
				deviceApiKeyId = gate.apiKeyId;
			}

			try {
				// Create run record
				const [run] = await db
					.insert(search_task_runs)
					.values({
						search_task_id: searchTask.id,
						status: 'queued',
						triggered_by: 'scheduler',
						// The device the run will execute on, for the per-device count.
						api_key_id: deviceApiKeyId,
						settings: {
							max_jobs: searchTask.max_jobs,
							skip_existing: searchTask.skip_existing,
							skip_first: searchTask.skip_first,
							stop_after_duplicates: searchTask.stop_after_duplicates ?? null,
							browser_provider: searchTask.browser_provider,
							...(searchTask.job_platform?.fetch_mode === 'feed' ? { fetch_mode: 'feed' } : {})
						}
					})
					.returning();

				// Update search_tasks status
				const userRecordForSchedule = await db.query.users.findFirst({
					where: eq(users.id, userId),
					columns: { timezone: true }
				});
				const schedTz =
					userRecordForSchedule?.timezone ||
					searchTask.profile.location_timezone ||
					searchTask.profile.browser_timezone ||
					'UTC';
				await db
					.update(search_tasks)
					.set({
						status: 'queued',
						status_message: 'Scheduled run waiting in queue',
						date_updated: new Date(),
						next_scheduled_run: calculateNextScheduledRun(
							searchTask.schedule_interval_hours ?? 24,
							searchTask.schedule_preferred_hour ?? 9,
							schedTz
						)
					})
					.where(eq(search_tasks.id, searchTask.id));

				// Add to BullMQ
				const job = await addScrapeJob({
					searchTaskId: searchTask.id,
					runId: run.id,
					searchUrl: effectiveSearchUrl,
					platformId: String(searchTask.platform_id),
					triggeredBy: 'scheduler',
					browserProvider: searchTask.browser_provider,
					...(searchTask.job_platform?.fetch_mode === 'feed' ? { fetchMode: 'feed' as const } : {}),
					...(searchTask.search_term ? { searchTerm: searchTask.search_term } : {})
				});

				// Update run with BullMQ job ID
				await db
					.update(search_task_runs)
					.set({ bullmq_job_id: job.id })
					.where(eq(search_task_runs.id, run.id));

				console.log(`📅 [Scheduler] Queued scheduled run for task ${searchTask.id}, run ${run.id}`);
			} catch (err) {
				console.error(`❌ [Scheduler] Failed to queue task ${searchTask.id}:`, err);
			}
		}
	} catch (error) {
		console.error(
			'❌ [Scheduler] Cycle error:',
			error instanceof Error ? error.message : String(error)
		);
	}
}

export async function startScheduler(
	rt: WorkerRuntime,
	options: SchedulerOptions = {}
): Promise<void> {
	console.log(`\n📅 [Scheduler] Starting task scheduler (poll: ${SCHEDULER_INTERVAL_SECONDS}s)`);

	await rt.periodicJobs.start({
		name: 'Scheduler',
		intervalMs: SCHEDULER_INTERVAL_SECONDS * 1000,
		runAtStart: true,
		run: () => runSchedulerCycle(rt, options)
	});
}
