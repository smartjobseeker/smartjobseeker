/**
 * Starting an import because somebody asked for it: every check between the
 * request and the queue. The scheduler has its own gates for a run nobody is
 * waiting for (worker/scheduler.ts); both end in `queueImportRun`.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';
import { checkDeviceRateBudget } from '#lib/server/device-rate-budget.ts';
import {
	getActiveJobForSearch,
	getWaitingJobForSearch,
	removeActiveJob
} from '#lib/server/queue/scraper-queue.ts';
import { getDeviceById, getPreferredDevice } from '#lib/server/sjs-browser-status.ts';
import {
	computeImportTaskBlockers,
	importStartUrl,
	providerRequiresDevice
} from '#lib/import-tasks/readiness.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';
import { queueImportRun } from './queue-run.ts';

/** What a minimal import costs. The worker charges the real amount afterwards. */
const MIN_RUN_CREDITS = 15;

export type StartedRun =
	| { ok: true; status: 'queued'; runId: number; jobId: string | undefined }
	| { ok: true; status: 'already_running' | 'already_queued' };

/** Throws what `requireCredits` throws when the account is out of them. */
export async function startImportRun(
	taskId: number,
	user: ImportTaskUser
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

	const isStaff = !!user.is_staff || !!user.is_admin;
	if (!isStaff) await requireCredits(user.id, MIN_RUN_CREDITS);

	if (await getActiveJobForSearch(taskId)) {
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

	// The authoritative gate. The detail page and the overview list show the same
	// blockers from the same function, but a task can only start once it has none.
	// A feed platform's run queries the ATS corpus on the worker: no browser, so
	// no device, and nothing to sign in to (planning/ATS-FEEDS.md).
	const needsDevice =
		task.job_platform?.fetch_mode !== 'feed' &&
		providerRequiresDevice(task.browser_provider, config.browserProvider);
	const device = !needsDevice
		? null
		: task.sjsbrowser_api_key
			? await getDeviceById(user.id, task.sjsbrowser_api_key)
			: await getPreferredDevice(user.id);
	const blockers = computeImportTaskBlockers({
		platformId: task.platform_id,
		platformName: task.job_platform?.name ?? null,
		taskSearchUrl: task.search_url,
		platformSearchPageUrl: task.job_platform?.search_page_url ?? null,
		platformUrl: task.job_platform?.url ?? null,
		platformLoginPageUrl: task.job_platform?.login_page_url ?? null,
		browserProvider: task.browser_provider,
		serverBrowserProvider: config.browserProvider,
		deviceConnected: !needsDevice || !!device,
		fetchMode: task.job_platform?.fetch_mode ?? null,
		platformStatus: task.job_platform?.status ?? null
	});
	if (blockers.length > 0) return refuse(400, blockers.map((b) => b.detail).join(' '));

	// A shared device serves several users, and this keeps what it asks of a job
	// board to a person's pace. Staff bypass.
	if (device && !isStaff) {
		const budget = await checkDeviceRateBudget({
			apiKeyId: device.apiKeyId,
			requesterId: user.id,
			isShared: device.isShared
		});
		if (!budget.allowed) {
			return refuse(429, budget.error ?? 'Rate limit reached for this device');
		}
	}

	const run = await queueImportRun(task, {
		triggeredBy: 'user',
		searchUrl,
		apiKeyId: device?.apiKeyId ?? null,
		demoUserId: user.is_demo ? user.id : null,
		statusMessage: 'Waiting in queue'
	});
	if (!run.queued) {
		return refuse(429, `This demo is limited to ${run.demoMax} import runs.`);
	}

	console.log(`[Import] Queued search ${taskId}, run ${run.runId}, BullMQ job ${run.jobId}`);
	return { ok: true, status: 'queued', runId: run.runId, jobId: run.jobId };
}
