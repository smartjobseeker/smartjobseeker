import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { search_task_run_items, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { removeActiveJob, removeWaitingJob } from '#lib/server/queue/scraper-queue.ts';
import { startImportRun } from '#lib/server/import-tasks/start-run.ts';

/**
 * POST /api/import-tasks/[id]/run
 *
 * Triggers a scrape for the given job search, once `import-tasks/start-run.ts`
 * finds nothing against it.
 *
 * Response:
 * - { status: 'queued', runId: N } - Job has been queued
 * - { status: 'already_running' } - This search is already running
 * - { status: 'already_queued' } - This search is already in queue
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const searchTaskId = parseIntParam(params.id, 'job search');

	const outcome = await startImportRun(searchTaskId, user);
	if (!outcome.ok) throw error(outcome.status, outcome.error);

	const { ok: _ok, ...started } = outcome;
	return json(started);
};

/**
 * DELETE /api/import-tasks/[id]/run
 *
 * Cancel a running or queued scrape.
 * Browser session cleanup is handled by the worker's failed event handler.
 */
export const DELETE: RequestHandler = async ({ params, locals, url }) => {
	const user = requireAuth(locals);
	const searchTaskId = parseIntParam(params.id, 'job search');
	const force = url.searchParams.get('force') === 'true';

	// Get the job search and verify ownership
	const searchTask = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		with: {
			profile: true
		}
	});

	if (!searchTask) {
		throw error(404, 'Job search not found');
	}

	// Verify the user owns this profile
	if (searchTask.profile.user_id !== user.id) {
		throw error(403, 'Not authorized to stop this job search');
	}

	// Force stop: directly cancel a stuck "stopping" run
	if (force) {
		const stoppingRun = await db.query.search_task_runs.findFirst({
			where: and(
				eq(search_task_runs.search_task_id, searchTaskId),
				inArray(search_task_runs.status, ['stopping', 'running', 'blocked'])
			),
			orderBy: desc(search_task_runs.started_at)
		});

		if (stoppingRun) {
			await db
				.update(search_task_runs)
				.set({
					status: 'cancelled',
					error_message: 'Force stopped by user',
					finished_at: new Date()
				})
				.where(eq(search_task_runs.id, stoppingRun.id));

			await db
				.update(search_task_run_items)
				.set({
					status: 'cancelled'
				})
				.where(
					and(
						eq(search_task_run_items.run_id, stoppingRun.id),
						inArray(search_task_run_items.status, ['pending', 'in_progress'])
					)
				);
		}

		await db
			.update(search_tasks)
			.set({
				status: 'idle',
				status_message: 'Force stopped by user',
				date_updated: new Date()
			})
			.where(eq(search_tasks.id, searchTaskId));

		await removeActiveJob(searchTaskId);

		console.log(`[API] Force stopped search ${searchTaskId}`);
		return json({ status: 'cancelled' });
	}

	// Try to remove from queue if waiting
	const removed = await removeWaitingJob(searchTaskId);
	if (removed) {
		// Find the queued run and update it
		const queuedRun = await db.query.search_task_runs.findFirst({
			where: and(
				eq(search_task_runs.search_task_id, searchTaskId),
				eq(search_task_runs.status, 'queued')
			),
			orderBy: desc(search_task_runs.started_at)
		});

		if (queuedRun) {
			await db
				.update(search_task_runs)
				.set({
					status: 'cancelled',
					error_message: 'Cancelled before start',
					finished_at: new Date()
				})
				.where(eq(search_task_runs.id, queuedRun.id));
		}

		await db
			.update(search_tasks)
			.set({
				status: 'idle',
				status_message: null,
				date_updated: new Date()
			})
			.where(eq(search_tasks.id, searchTaskId));

		console.log(`[API] Removed queued job for search ${searchTaskId}`);
		return json({ status: 'removed_from_queue' });
	}

	// Find the running/blocked run in the database
	const runningRun = await db.query.search_task_runs.findFirst({
		where: and(
			eq(search_task_runs.search_task_id, searchTaskId),
			inArray(search_task_runs.status, ['running', 'blocked'])
		),
		orderBy: desc(search_task_runs.started_at)
	});

	if (!runningRun) {
		return json({ status: 'not_found' });
	}

	// Mark as "stopping" so the worker picks it up via isRunCancelled()
	// and the UI shows the in-progress cancellation to all users.
	// The worker will set the final "cancelled" status when it actually stops.
	await db
		.update(search_task_runs)
		.set({
			status: 'stopping'
		})
		.where(eq(search_task_runs.id, runningRun.id));

	await db
		.update(search_tasks)
		.set({
			status: 'stopping',
			status_message: 'Stopping...',
			date_updated: new Date()
		})
		.where(eq(search_tasks.id, searchTaskId));

	// The worker's cancel checker (5s poll) detects "stopping" and calls
	// worker.cancelJob() which sends the abort signal to the child process.
	// We do NOT call removeActiveJob() here — it would moveToFailed() in Redis
	// which prevents cancelJob() from delivering the abort signal, leaving the
	// child process running and the run stuck in "stopping" state.

	console.log(`[API] Requested stop for search ${searchTaskId}`);
	return json({ status: 'cancellation_requested' });
};

/**
 * GET /api/import-tasks/[id]/run
 *
 * Get the current scrape status for polling
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const searchTaskId = parseIntParam(params.id, 'job search');

	const searchTask = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		with: {
			profile: true
		}
	});

	if (!searchTask) {
		throw error(404, 'Job search not found');
	}

	if (searchTask.profile.user_id !== user.id) {
		throw error(403, 'Not authorized');
	}

	// Get the most recent run
	const latestRun = await db.query.search_task_runs.findFirst({
		where: eq(search_task_runs.search_task_id, searchTaskId),
		orderBy: desc(search_task_runs.started_at)
	});

	return json({
		status: searchTask.status,
		statusMessage: searchTask.status_message,
		lastRun: searchTask.last_run,
		jobsFound: searchTask.last_run_jobs_found,
		currentRunId: latestRun?.id,
		currentRunStatus: latestRun?.status,
		nextScheduledRun: (searchTask as Record<string, unknown>).next_scheduled_run ?? null
	});
};
