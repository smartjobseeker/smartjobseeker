/**
 * Starting an import because somebody asked for it: every check between the
 * request and the queue. The scheduler has its own gates for a run nobody is
 * waiting for (worker/scheduler.ts); both end in `queueImportRun`.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_tasks } from '#lib/server/db/schema.ts';
import { getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import {
	getActiveJobForSearch,
	getWaitingJobForSearch,
	removeActiveJob
} from '#lib/server/queue/scraper-queue.ts';
import { importStartUrl } from '#lib/import-tasks/readiness.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';
import { queueImportRun } from './queue-run.ts';
import { deviceForTask, taskBlockers } from './task-blockers.ts';
import type { TaskRow } from './task-lock.ts';
import { MIN_RUN_CREDITS } from './unpaid-run.ts';

export type StartedRun =
	| {
			ok: true;
			status: 'queued';
			runId: number;
			jobId: string | undefined;
			/** Set when it waits for its device: the moment it may start. */
			startAt?: Date;
	  }
	| { ok: true; status: 'already_running' | 'already_queued' };

const STILL_STOPPING = 'This import is still stopping. Try again in a minute.';

export async function startImportRun(
	taskId: number,
	user: ImportTaskUser,
	/**
	 * `mayWait`: a device that ran an import moments ago takes this one in its turn,
	 * a few minutes later, where one person pressing Run is told to come back. For a
	 * set of tasks started together, whose second would never start otherwise.
	 *
	 * `onlyIf`: what must hold of the task for this start, as the sentence that says
	 * why not, or null. Asked of the row the run is made from, and again of the row
	 * as it is when the run is recorded, which nobody can change in between.
	 */
	options: { mayWait?: boolean; onlyIf?: (task: TaskRow) => string | null } = {}
): Promise<StartedRun | Refused> {
	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, taskId),
		with: {
			profile: true,
			job_platform: true
		}
	});
	if (!task) return refuse(404, 'Job search not found');
	if (task.profile.user_id !== user.id) {
		return refuse(403, 'Not authorized to run this job search');
	}
	const changed = options.onlyIf?.(task);
	if (changed) return refuse(409, changed);

	const isStaff = !!user.is_staff || !!user.is_admin;
	if (!isStaff) {
		const balance = await getBalance(user.id, { background: true });
		if (balance.available < MIN_RUN_CREDITS) return refuse(403, outOfCreditsMessage(balance));
	}

	if (await getActiveJobForSearch(taskId)) {
		// Its worker still has to end it. Taking the job away would keep it from that.
		if (task.status === 'stopping') return refuse(409, STILL_STOPPING);
		// A job the queue calls active while the task says it stopped is stale.
		if (task.status !== 'running' && task.status !== 'queued' && task.status !== 'blocked') {
			console.log(
				`[Import] Cleaning up stale BullMQ job for search ${taskId} (DB status: ${task.status})`
			);
			await removeActiveJob(taskId);
		} else {
			return { ok: true, status: 'already_running' };
		}
	}
	if (await getWaitingJobForSearch(taskId)) return { ok: true, status: 'already_queued' };

	if (!task.platform_id) return refuse(400, 'Job search has no platform configured');
	const searchUrl = importStartUrl({
		taskSearchUrl: task.search_url,
		platformSearchPageUrl: task.job_platform?.search_page_url,
		platformUrl: task.job_platform?.url
	});
	if (!searchUrl) {
		return refuse(400, 'Job search has no search URL and the platform has no URL configured');
	}

	// The authoritative gate. The detail page, the overview list and the MCP read
	// show the same blockers, but a task can only start once it has none.
	const device = await deviceForTask(task, user.id);
	const blockers = taskBlockers(task, device);
	if (blockers.length > 0) return refuse(400, blockers.map((b) => b.detail).join(' '));

	const run = await queueImportRun(task, {
		triggeredBy: 'user',
		searchUrl,
		apiKeyId: device?.apiKeyId ?? null,
		demoUserId: user.is_demo ? user.id : null,
		statusMessage: 'Waiting in queue',
		// A shared device serves several users, and this keeps what it asks of a job
		// board to a person's pace. Staff bypass.
		...(device && !isStaff
			? {
					pace: {
						requesterId: user.id,
						isShared: device.isShared,
						mayWait: options.mayWait
					}
				}
			: {}),
		...(options.onlyIf ? { onlyIf: options.onlyIf } : {})
	});
	if (!run.queued) {
		if ('refused' in run) return refuse(409, run.refused);
		if ('unfinished' in run) {
			if (run.unfinished === 'stopping') return refuse(409, STILL_STOPPING);
			return {
				ok: true,
				status: run.unfinished === 'waiting' ? 'already_queued' : 'already_running'
			};
		}
		if ('budget' in run) {
			return refuse(429, run.budget.error ?? 'Rate limit reached for this device');
		}
		return refuse(429, `This demo is limited to ${run.demoMax} import runs.`);
	}

	console.log(`[Import] Queued search ${taskId}, run ${run.runId}, BullMQ job ${run.jobId}`);
	return {
		ok: true,
		status: 'queued',
		runId: run.runId,
		jobId: run.jobId,
		...(run.startAt ? { startAt: run.startAt } : {})
	};
}
