/**
 * The import task scheduler: every minute, queue a run for each search task
 * whose next scheduled run is due, after the same account, credit and device
 * checks a person pressing Run goes through, and move the task to its next
 * slot.
 */
import { and, dbDirect as db, eq, isNotNull, lte, notInArray } from '#lib/server/db/index.ts';
import { search_tasks, users } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { describeSpendBlock, getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import { getBalance } from '#lib/server/billing/credits.ts';
import { type DevicePace, queueImportRun } from '#lib/server/import-tasks/queue-run.ts';
import { PLATFORM_PAUSED } from '#lib/job-platforms/taxonomy.ts';
import { getActiveJobForSearch, getWaitingJobForSearch } from '#lib/server/queue/scraper-queue.ts';
import { firstKnownTimezone } from '#lib/server/utils/zoned-hour.ts';
import { notifyOutOfCredits } from './out-of-credits-notice.ts';
import { calculateNextScheduledRun, scheduledBudgetAction } from './scheduling.ts';
import { importStartUrl } from '#lib/import-tasks/readiness.ts';
import { spreadRunSlot } from '#lib/import-tasks/run-spread.ts';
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
	| {
			action: 'go';
			apiKeyId: number | null;
			/** Asked again when the run is recorded: a person may start one in between. */
			pace?: DevicePace;
	  }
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
	job_platform: { fetch_mode: string | null } | null;
}): Promise<void> {
	const userRecord = task.profile?.user_id
		? await db.query.users.findFirst({
				where: eq(users.id, task.profile.user_id),
				columns: { timezone: true }
			})
		: null;
	const tz = firstKnownTimezone(
		userRecord?.timezone,
		task.profile?.location_timezone,
		task.profile?.browser_timezone
	);
	await db
		.update(search_tasks)
		.set({
			next_scheduled_run: spreadRunSlot(
				calculateNextScheduledRun(
					task.schedule_interval_hours ?? 24,
					task.schedule_preferred_hour ?? 9,
					tz
				),
				task.job_platform?.fetch_mode
			)
		})
		.where(eq(search_tasks.id, task.id));
}

/** One due task: queue its run, or say why not and move it to its next slot. */
async function startDueTask(searchTask: ScheduledTask, options: SchedulerOptions): Promise<void> {
	if (!searchTask.platform_id) {
		console.log(`⏭️  [Scheduler] Skipping task ${searchTask.id}: missing platform`);
		return;
	}

	// A paused platform is a board we stopped reading (Dribbble, over its
	// terms); the task page shows the same blocker. Deferred so it is not
	// picked up again every cycle.
	if (searchTask.job_platform?.status === PLATFORM_PAUSED) {
		console.log(
			`⏭️  [Scheduler] Skipping task ${searchTask.id}: platform ${searchTask.job_platform.name} is paused`
		);
		await deferScheduledTask(searchTask);
		return;
	}

	const effectiveSearchUrl = importStartUrl({
		taskSearchUrl: searchTask.search_url,
		platformSearchPageUrl: searchTask.job_platform?.search_page_url,
		platformUrl: searchTask.job_platform?.url
	});
	if (!effectiveSearchUrl) {
		console.log(
			`⏭️  [Scheduler] Skipping task ${searchTask.id}: no search_url on task and no URL on platform`
		);
		return;
	}

	// An install without browser import has nothing that would pick the run
	// up: it would wait in its queue until the recovery cancelled it.
	if (searchTask.job_platform?.fetch_mode !== 'feed' && !config.browserImport) {
		console.log(
			`⏭️  [Scheduler] Skipping task ${searchTask.id}: this install has no browser import`
		);
		await deferScheduledTask(searchTask);
		return;
	}

	if (!searchTask.profile?.user_id) {
		console.log(
			`⏭️  [Scheduler] Skipping task ${searchTask.id}: profile has no user_id (orphaned)`
		);
		return;
	}
	const userId = searchTask.profile.user_id;

	// Check no existing BullMQ job
	const [activeJob, waitingJob] = await Promise.all([
		getActiveJobForSearch(searchTask.id),
		getWaitingJobForSearch(searchTask.id)
	]);
	if (activeJob || waitingJob) {
		console.log(`⏭️  [Scheduler] Skipping task ${searchTask.id}: already in queue`);
		return;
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
			return;
		}

		const balance = await getBalance(userId, { background: true });
		if (balance.available < 15) {
			console.log(
				`⏭️  [Scheduler] Skipping task ${searchTask.id}: insufficient credits (${balance.available} available)`
			);
			await notifyOutOfCredits(userId, balance);
			await deferScheduledTask(searchTask);
			return;
		}
	} catch {
		return;
	}

	// The device this run will use, and its rate budget: the same one the
	// run endpoint applies when a person presses Run. A feed run uses no
	// device. Without a gate (an install with no browser import) there is
	// nothing to check.
	let deviceApiKeyId: number | null = null;
	let pace: DevicePace | undefined;
	if (searchTask.job_platform?.fetch_mode !== 'feed' && options.deviceGate) {
		const gate = await options.deviceGate(searchTask, userId);
		if (gate.action === 'wait' || gate.action === 'skip') return;
		if (gate.action === 'defer') {
			await deferScheduledTask(searchTask);
			return;
		}
		deviceApiKeyId = gate.apiKeyId;
		pace = gate.pace;
	}

	try {
		const owner = await db.query.users.findFirst({
			where: eq(users.id, userId),
			columns: { timezone: true, is_demo: true }
		});

		const schedTz = firstKnownTimezone(
			owner?.timezone,
			searchTask.profile.location_timezone,
			searchTask.profile.browser_timezone
		);
		const run = await queueImportRun(searchTask, {
			triggeredBy: 'scheduler',
			searchUrl: effectiveSearchUrl,
			apiKeyId: deviceApiKeyId,
			...(pace ? { pace } : {}),
			// A demo's runs count against its link's limit, as they do for the Run
			// button: its visitor can set a schedule too.
			demoUserId: owner?.is_demo ? userId : null,
			statusMessage: 'Scheduled run waiting in queue',
			nextScheduledRun: spreadRunSlot(
				calculateNextScheduledRun(
					searchTask.schedule_interval_hours ?? 24,
					searchTask.schedule_preferred_hour ?? 9,
					schedTz
				),
				searchTask.job_platform?.fetch_mode
			)
		});
		if (!run.queued && 'budget' in run) {
			// Still due after a 'wait', so the next cycle asks again.
			const action = scheduledBudgetAction(run.budget);
			console.log(
				`⏭️  [Scheduler] Task ${searchTask.id}: its device took another run (${run.budget.reason})`
			);
			if (action === 'defer') await deferScheduledTask(searchTask);
			return;
		}
		if (!run.queued && ('unfinished' in run || 'refused' in run)) {
			// Somebody started or changed it since the cycle read it. It is looked at
			// again in the next one.
			const why = 'refused' in run ? run.refused : `its last run is ${run.unfinished}`;
			console.log(`⏭️  [Scheduler] Skipping task ${searchTask.id}: ${why}`);
			return;
		}
		if (!run.queued) {
			console.log(
				`⏭️  [Scheduler] Skipping task ${searchTask.id}: demo has used the import runs its link allows`
			);
			await deferScheduledTask(searchTask);
			return;
		}

		console.log(`📅 [Scheduler] Queued scheduled run for task ${searchTask.id}, run ${run.runId}`);
	} catch (err) {
		console.error(`❌ [Scheduler] Failed to queue task ${searchTask.id}:`, err);
	}
}

async function runSchedulerCycle(rt: WorkerRuntime, options: SchedulerOptions): Promise<void> {
	try {
		const dueTasks = await loadDueTasks();

		if (dueTasks.length === 0) return;

		console.log(`\n📅 [Scheduler] Found ${dueTasks.length} task(s) due for scheduled run`);

		for (const searchTask of dueTasks) {
			if (!rt.isRunning()) break;

			// Its own: one task that cannot be handled must not keep the ones after it,
			// which are other people's, from starting (SEC-067).
			try {
				await startDueTask(searchTask, options);
			} catch (err) {
				console.error(`❌ [Scheduler] Task ${searchTask.id} failed:`, err);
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
