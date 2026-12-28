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
 * Counted from `device_runs`, where each run is written down as it is recorded,
 * by the run endpoint and the scheduler alike, with the device it was given and
 * whose task it is. Not from the runs themselves: those go with their task, and
 * a person who deletes it would have their runs back (SEC-074).
 */

import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, gt, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { device_runs, profiles, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import type { FailureKind } from '#lib/import-tasks/failure-kinds.ts';
import { CANCELLED_BEFORE_START } from '#lib/server/import-tasks/stop-run.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// Starting defaults — tune from telemetry once real devices serve real sharees.
export const DEVICE_MIN_RUN_SPACING_MS = 3 * 60 * 1000; // ≥3 min between runs
export const DEVICE_MAX_RUNS_PER_DAY = 40; // footprint ceiling per device/IP
export const SHAREE_MAX_RUNS_PER_DAY = 10; // per non-owner sharee on a device

const REFUSED_BY_DEVICE: FailureKind = 'device_owner_only';

/**
 * A run that ended before it began never opened a browser, so it counts for
 * nothing here. Not only the ones `import-tasks/cancel-waiting.ts` ended: a run
 * that waits its turn starts at a planned moment, and whatever ends it before
 * that leaves its end ahead of its start. One whose task is deleted since counts
 * once its moment has come: nothing says any more how it ended. Nor one that the
 * device refused, since it runs its owner's imports only: its owner would wait
 * for turns that somebody else's schedule takes for nothing (SEC-077).
 */
const began = () =>
	or(
		and(isNull(device_runs.run_id), lte(device_runs.started_at, sql`now()`)),
		and(
			isNotNull(device_runs.run_id),
			sql`${search_task_runs.failure_kind} IS DISTINCT FROM ${REFUSED_BY_DEVICE}`,
			or(
				isNull(search_task_runs.finished_at),
				gt(search_task_runs.finished_at, search_task_runs.started_at)
			)
		)
	);

/**
 * One its own account took back while it waited, which held the device's next
 * turns until then. It counts for that person and for nothing else: without a
 * limit, starts that are taken back and asked again keep everyone else off the
 * device (SEC-076). So does one that went with its task before its moment came,
 * and one the device refused.
 */
const takenBack = () =>
	or(
		isNull(device_runs.run_id),
		eq(search_task_runs.failure_kind, REFUSED_BY_DEVICE),
		and(
			eq(search_task_runs.status, 'cancelled'),
			eq(search_task_runs.error_message, CANCELLED_BEFORE_START)
		)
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

/** The account whose task this is; null for a profile without one. */
export async function taskOwner(
	tx: Pick<typeof db, 'select'>,
	taskId: number | null
): Promise<string | null> {
	if (taskId === null) return null;
	const [profile] = await tx
		.select({ userId: profiles.user_id })
		.from(search_tasks)
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.where(eq(search_tasks.id, taskId));
	return profile?.userId ?? null;
}

/**
 * Write down that this run was given this device, in the transaction that
 * records the run. Older ones of the device count for nothing any more and go.
 */
export async function recordDeviceRun(
	tx: Pick<typeof db, 'insert' | 'delete'>,
	run: { apiKeyId: number; userId: string | null; runId: number; startedAt: Date }
): Promise<void> {
	await tx
		.delete(device_runs)
		.where(
			and(
				eq(device_runs.api_key_id, run.apiKeyId),
				lt(device_runs.started_at, new Date(Date.now() - DAY_MS))
			)
		);
	await tx.insert(device_runs).values({
		api_key_id: run.apiKeyId,
		user_id: run.userId,
		run_id: run.runId,
		started_at: run.startedAt
	});
}

/**
 * A run went to another device than it was recorded on, or to its first: queued
 * without one, it was counted nowhere yet. It counts there (SEC-075).
 */
export async function moveRunToDevice(runId: number, apiKeyId: number): Promise<void> {
	await db.transaction((tx) => moveRun(tx, runId, apiKeyId));
}

/**
 * The same to a device that is somebody else's, held to what a run started there
 * is held to: its limits were not asked when this one was queued elsewhere.
 * Answers the refusal, with the run left where it was.
 */
export async function moveRunToSharedDevice(
	runId: number,
	apiKeyId: number,
	requesterId: string
): Promise<RateBudgetResult> {
	return await db.transaction(async (tx) => {
		await lockDeviceRuns(tx, apiKeyId);
		const budget = await checkDeviceRateBudget({ apiKeyId, requesterId, isShared: true }, tx);
		// From now, not from when it was queued: that may be long ago, and the next
		// one is held to a few minutes after this one.
		if (budget.allowed) await moveRun(tx, runId, apiKeyId, new Date());
		return budget;
	});
}

async function moveRun(
	tx: Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>,
	runId: number,
	apiKeyId: number,
	startsAt?: Date
): Promise<void> {
	const start = startsAt ? { started_at: startsAt } : {};
	const [run] = await tx
		.update(search_task_runs)
		.set({ api_key_id: apiKeyId, ...start })
		.where(eq(search_task_runs.id, runId))
		.returning({
			startedAt: search_task_runs.started_at,
			taskId: search_task_runs.search_task_id
		});
	if (!run) return;
	const counted = await tx
		.update(device_runs)
		.set({ api_key_id: apiKeyId, ...start })
		.where(eq(device_runs.run_id, runId))
		.returning({ id: device_runs.id });
	if (counted.length > 0) return;
	await recordDeviceRun(tx, {
		apiKeyId,
		userId: await taskOwner(tx, run.taskId),
		runId,
		startedAt: run.startedAt
	});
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
	const deviceRuns = await from
		.select({ started_at: device_runs.started_at })
		.from(device_runs)
		.leftJoin(search_task_runs, eq(search_task_runs.id, device_runs.run_id))
		.where(
			and(eq(device_runs.api_key_id, params.apiKeyId), gt(device_runs.started_at, since), began())
		)
		.orderBy(desc(device_runs.started_at));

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
			.select({ id: device_runs.id })
			.from(device_runs)
			.leftJoin(search_task_runs, eq(search_task_runs.id, device_runs.run_id))
			.where(
				and(
					eq(device_runs.api_key_id, params.apiKeyId),
					eq(device_runs.user_id, params.requesterId),
					gt(device_runs.started_at, since),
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
