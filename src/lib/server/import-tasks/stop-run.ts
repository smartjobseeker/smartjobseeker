/**
 * Asking a running import to stop: the person themselves ("Stop" on their
 * import), the owner of the device it runs on, who takes the browser back, the
 * tunnel server when the person may not use that device any more, or staff.
 *
 * A run is asked and not ended here. The worker sees `stopping`, aborts the
 * scrape and writes the final `cancelled`, so what was imported stays and the
 * run counts as stopped, not as failed.
 */

import { and, eq, inArray } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';

/** What the person whose import it was reads on it, when they did not stop it themselves. */
export const STOPPED_BY_DEVICE_OWNER = "Stopped: the device's owner took the browser back";
export const STOPPED_NO_ACCESS = 'Stopped: you can no longer use the device it ran on';
export const STOPPED_BY_STAFF = 'Stopped by the Smart Job Seeker team';
const REASONS: string[] = [STOPPED_BY_DEVICE_OWNER, STOPPED_NO_ACCESS, STOPPED_BY_STAFF];

/** On a run the person ended themselves without waiting for the worker. */
export const FORCE_STOPPED = 'Force stopped by user';

/** On a run its own account took back while it waited its turn. */
export const CANCELLED_BEFORE_START = 'Cancelled before start';

/** On a run that was asked to stop and whose worker did not answer in time. */
export const STOP_TIMED_OUT = 'Stop timed out';

/**
 * What a cancelled run can say while its worker is still at it: these ends are
 * written without the worker, and a forced one keeps somebody else's reason.
 */
export const MAY_STILL_RUN = [...REASONS, FORCE_STOPPED, STOP_TIMED_OUT];

/** Ask a run to stop. False when it was not running any more. */
export async function requestRunStop(runId: number, reason?: string): Promise<boolean> {
	// Together: how long a stop has waited is read off the task (run-recovery.ts),
	// which in between would still have its change from before.
	return await db.transaction(async (tx) => {
		const [run] = await tx
			.update(search_task_runs)
			.set({ status: 'stopping', ...(reason && { error_message: reason }) })
			.where(
				and(
					eq(search_task_runs.id, runId),
					inArray(search_task_runs.status, ['running', 'blocked'])
				)
			)
			.returning({ taskId: search_task_runs.search_task_id });
		if (!run) return false;

		await tx
			.update(search_tasks)
			.set({ status: 'stopping', status_message: 'Stopping...', date_updated: new Date() })
			.where(eq(search_tasks.id, run.taskId));
		return true;
	});
}

/** What a run that has now stopped says: why, when somebody else stopped it. */
export async function stoppedMessage(runId: number, byUser: string): Promise<string> {
	const run = await db.query.search_task_runs.findFirst({
		where: eq(search_task_runs.id, runId),
		columns: { error_message: true }
	});
	const reason = run?.error_message;
	return reason && REASONS.includes(reason) ? reason : byUser;
}

/**
 * Whether a run that is ending was stopped by the person it is for, which is
 * what it is charged by: somebody asked it to stop, and it was nobody else. A
 * restart and a crash look like a stop from inside the run, and leave it
 * `running` here. Forcing it skips the asking and writes the end itself, and so
 * does a stop that got no answer in time, which keeps anyone else's reason. Ask
 * before writing how the run ended.
 */
export async function stoppedByItsOwner(runId: number): Promise<boolean> {
	const run = await db.query.search_task_runs.findFirst({
		where: eq(search_task_runs.id, runId),
		columns: { status: true, error_message: true }
	});
	if (run?.status === 'cancelled') {
		return run.error_message === FORCE_STOPPED || run.error_message === STOP_TIMED_OUT;
	}
	return run?.status === 'stopping' && !REASONS.includes(run.error_message ?? '');
}
