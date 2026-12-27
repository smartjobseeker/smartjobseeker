/**
 * Per-device / per-sharee import rate budget.
 *
 * A shared device serves several users, and naive fan-out multiplies what it
 * asks of a job board. This caps it at enqueue time, so one device does not ask
 * for more than a person reasonably would:
 *
 *   - Device guard (applies to everyone using the device):
 *       · minimum spacing between runs on the device
 *       · a daily run ceiling for the device
 *   - Per-sharee cap (fairness between the people sharing a device): a daily
 *       run cap for a non-owner sharee on a device shared with them.
 *
 * The owner running their own device is subject to the device guard but not the
 * per-sharee cap.
 *
 * Runs carry the resolved device on `search_task_runs.api_key_id` (set at
 * enqueue, by the run endpoint and by the scheduler alike), so the per-device count is exact regardless of whether the task
 * pinned a device or used the preferred-device fallback. The per-sharee count
 * joins run → task → profile to attribute the run to its triggering user (only
 * the profile owner can run a task, so that user is the sharee).
 */

import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { profiles, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { CANCELLED_BEFORE_START } from '#lib/server/import-tasks/stop-run.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// Starting defaults — tune from telemetry once real devices serve real sharees.
export const DEVICE_MIN_RUN_SPACING_MS = 3 * 60 * 1000; // ≥3 min between runs
export const DEVICE_MAX_RUNS_PER_DAY = 40; // footprint ceiling per device/IP
export const SHAREE_MAX_RUNS_PER_DAY = 10; // per non-owner sharee on a device

/**
 * A run that ended before it began never opened a browser, so it counts for
 * nothing here. Not only the ones `import-tasks/cancel-waiting.ts` ended: a run
 * that waits its turn starts at a planned moment, and whatever ends it before
 * that leaves its end ahead of its start.
 */
const began = () =>
	or(
		isNull(search_task_runs.finished_at),
		gt(search_task_runs.finished_at, search_task_runs.started_at)
	);

/**
 * One its own account took back while it waited, which held the device's next
 * turns until then. It counts for that person and for nothing else: without a
 * limit, starts that are taken back and asked again keep everyone else off the
 * device (SEC-076).
 */
const takenBack = () =>
	and(
		eq(search_task_runs.status, 'cancelled'),
		eq(search_task_runs.error_message, CANCELLED_BEFORE_START)
	);

export interface RateBudgetResult {
	allowed: boolean;
	error?: string;
	/**
	 * Which limit refused. A caller with no person to show `error` to (the
	 * scheduler) decides from this: `device_spacing` passes in minutes, the two
	 * daily limits do not.
	 */
	reason?: 'device_daily' | 'device_spacing' | 'sharee_daily';
	/** With `device_spacing`: when the device's next run may start. */
	nextAt?: Date;
}

/**
 * Let one run at a time be counted and recorded on this device, until the
 * transaction ends. Without it, requests sent together each count before any of
 * them is recorded, and all of them pass.
 */
export async function lockDeviceRuns(
	tx: Pick<typeof db, 'execute'>,
	apiKeyId: number
): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device-runs:${apiKeyId}`}))`);
}

/**
 * Check whether a scrape run may be enqueued on `apiKeyId` by `requesterId`.
 * `isShared` is true when the requester is a sharee (not the device owner).
 */
export async function checkDeviceRateBudget(
	params: {
		apiKeyId: number;
		requesterId: string;
		isShared: boolean;
	},
	/** The transaction that records the run, once it holds `lockDeviceRuns`. */
	from: Pick<typeof db, 'select'> = db
): Promise<RateBudgetResult> {
	const since = new Date(Date.now() - DAY_MS);

	// All runs on this device in the last 24h, newest first — gives both the
	// device-level count and the most-recent run (for spacing) in one query.
	// Exact: api_key_id is recorded on every run at enqueue.
	const deviceRuns = await from
		.select({ started_at: search_task_runs.started_at })
		.from(search_task_runs)
		.where(
			and(
				eq(search_task_runs.api_key_id, params.apiKeyId),
				gt(search_task_runs.started_at, since),
				began()
			)
		)
		.orderBy(desc(search_task_runs.started_at));

	if (deviceRuns.length >= DEVICE_MAX_RUNS_PER_DAY) {
		return {
			allowed: false,
			reason: 'device_daily',
			error: `This device has hit its daily import limit (${DEVICE_MAX_RUNS_PER_DAY}/day). Try again later.`
		};
	}

	// Per-sharee daily cap — only for non-owners.
	if (params.isShared) {
		const shareeRuns = await from
			.select({ id: search_task_runs.id })
			.from(search_task_runs)
			.innerJoin(search_tasks, eq(search_task_runs.search_task_id, search_tasks.id))
			.innerJoin(profiles, eq(search_tasks.profile_id, profiles.id))
			.where(
				and(
					eq(search_task_runs.api_key_id, params.apiKeyId),
					eq(profiles.user_id, params.requesterId),
					gt(search_task_runs.started_at, since),
					or(began(), takenBack())
				)
			);

		if (shareeRuns.length >= SHAREE_MAX_RUNS_PER_DAY) {
			return {
				allowed: false,
				reason: 'sharee_daily',
				error: `You've reached your daily limit on this shared device (${SHAREE_MAX_RUNS_PER_DAY}/day). Try again tomorrow, or connect your own device.`
			};
		}
	}

	// Last, because it is the one limit that passes by itself: a run told to wait
	// for it (queue-run.ts, `mayWait`) has been held to the daily ones by then. A
	// run queued for a later moment carries that moment, so the next is spaced from
	// there.
	const lastRunAt = deviceRuns[0]?.started_at;
	const nextAt = lastRunAt && new Date(new Date(lastRunAt).getTime() + DEVICE_MIN_RUN_SPACING_MS);
	if (nextAt && nextAt.getTime() > Date.now()) {
		const wait = nextAt.getTime() - Date.now();
		return {
			allowed: false,
			reason: 'device_spacing',
			// Further off than one run's spacing: others are waiting their turn.
			error:
				wait > DEVICE_MIN_RUN_SPACING_MS
					? `Other imports are waiting for this device. The next one can start in about ${Math.ceil(wait / 60_000)} minutes.`
					: 'This device ran an import moments ago. Please wait a few minutes between runs.',
			nextAt
		};
	}

	return { allowed: true };
}
