/**
 * The status of an import run, and how it is written.
 *
 * Every run of a search task, whatever fetches its jobs, reports through
 * these: a `search_task_runs` row and its task's `status` / `status_message`,
 * kept in step, and the cancel and outcome rules the task page reads. The
 * feed run (`feed/feed-run.ts`) uses them as they are; a browser import adds
 * its own failure ladder and partial-result wording on top.
 */
import { and, dbDirect, eq, notInArray, sql } from '#lib/server/db/index.ts';
import { job_platforms, search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import { clearAuthBlock, evaluateAuthBlock } from '#lib/server/import-tasks/auth-block.ts';
import { NO_NEW_JOBS } from '#lib/search-task-status.ts';
import type { FailureKind } from '#lib/import-tasks/failure-kinds.ts';
import {
	LLMAuthenticationError,
	LLMError,
	LLMQuotaExceededError,
	LLMRateLimitError,
	SpendBlockedError
} from '#lib/server/llm/index.ts';
import { log } from './run-log.ts';

export type JobSearchStatus =
	'idle' | 'queued' | 'running' | 'blocked' | 'success' | 'partial' | 'error' | 'cancelled';

export interface StatusUpdate {
	status: JobSearchStatus;
	status_message: string | null;
	last_run_jobs_found?: number;
	last_run?: Date;
	/**
	 * Machine-readable cause, set on every `error` status, and on a `partial` one
	 * that could not read most jobs (`jobs_unreadable`). The same branch that
	 * picks the sentence picks the kind, so the two can't drift — which is the
	 * point: `status_message` is prose meant to be reworded, and everything that
	 * needs to *act* on a failure reads this instead.
	 */
	failure_kind?: FailureKind | null;
}

/** The run a status belongs to. */
export interface RunContext {
	searchTaskId: number;
	runId: number;
	platformId: string;
}

/** Sentences for the failures any import can have; a browser import adds its own. */
export const IMPORT_ERROR_MESSAGES = {
	quotaExceeded: 'AI service quota reached',
	authFailed: 'AI service authentication failed',
	rateLimited: 'AI service temporarily unavailable',
	unknown: 'An unexpected error occurred'
} as const;

export const IMPORT_PARTIAL_MESSAGES = {
	noJobsFound: NO_NEW_JOBS,
	someJobsFailed: 'Completed with some errors'
} as const;

/** Thrown inside a run when its user stopped it. */
export class JobCancelledError extends Error {
	constructor() {
		super('Job cancelled by user');
		this.name = 'JobCancelledError';
	}
}

/**
 * Update both the search_task_runs and search_tasks tables.
 * Keeps them in sync so the dashboard can show current status from either.
 *
 * Progress (`running`, `blocked`) is not written over a Stop. The stop sets the
 * run to `stopping` and waits for the run to notice; a progress line written in
 * between used to put `running` back, and the stop was forgotten.
 */
export async function updateRunStatus(ctx: RunContext, statusUpdate: StatusUpdate): Promise<void> {
	// Update the run record
	const runData: Record<string, unknown> = {
		status: statusUpdate.status,
		error_message: statusUpdate.status_message
	};
	// Only terminal failures carry a kind; leave the column alone otherwise so a
	// "running" update can't wipe the classification an earlier write recorded.
	if (statusUpdate.failure_kind !== undefined) {
		runData.failure_kind = statusUpdate.failure_kind;
	}
	if (statusUpdate.last_run_jobs_found != null) {
		runData.jobs_found = statusUpdate.last_run_jobs_found;
	}
	if (['success', 'partial', 'error'].includes(statusUpdate.status)) {
		runData.finished_at = new Date();
	}
	const thisRun = eq(search_task_runs.id, ctx.runId);
	if (statusUpdate.status === 'running' || statusUpdate.status === 'blocked') {
		const written = await dbDirect
			.update(search_task_runs)
			.set(runData)
			.where(and(thisRun, notInArray(search_task_runs.status, ['stopping', 'cancelled'])))
			.returning({ id: search_task_runs.id });
		if (written.length === 0) return;
	} else {
		await dbDirect.update(search_task_runs).set(runData).where(thisRun);
	}

	// Platform signals: when a run reaches a terminal state, count it against
	// its platform. "success" with any outcome → success; "partial" → success
	// only if jobs were found (otherwise the partial result was a noisy crash);
	// "error" → failure, and so is a run that could not read most jobs. Best-effort — a failed update here mustn't break the run.
	const platformId = Number(ctx.platformId);
	const isTerminal = ['success', 'partial', 'error'].includes(statusUpdate.status);
	if (isTerminal && Number.isFinite(platformId) && platformId > 0) {
		const jobsFound = statusUpdate.last_run_jobs_found ?? 0;
		const isSuccess =
			statusUpdate.failure_kind !== 'jobs_unreadable' &&
			(statusUpdate.status === 'success' || (statusUpdate.status === 'partial' && jobsFound > 0));
		try {
			if (isSuccess) {
				await dbDirect
					.update(job_platforms)
					.set({
						success_count: sql`${job_platforms.success_count} + 1`,
						last_success_at: new Date()
					})
					.where(eq(job_platforms.id, platformId));
			} else {
				await dbDirect
					.update(job_platforms)
					.set({
						failure_count: sql`${job_platforms.failure_count} + 1`,
						last_failure_at: new Date()
					})
					.where(eq(job_platforms.id, platformId));
			}
		} catch (err) {
			console.warn(
				`[import] Failed to record platform signal for ${platformId}:`,
				err instanceof Error ? err.message : err
			);
		}
	}

	// Also update the search_tasks table for quick dashboard access
	const taskData: Record<string, unknown> = {
		status: statusUpdate.status,
		status_message: statusUpdate.status_message
	};
	if (statusUpdate.last_run_jobs_found != null) {
		taskData.last_run_jobs_found = statusUpdate.last_run_jobs_found;
	}
	if (statusUpdate.last_run != null) taskData.last_run = statusUpdate.last_run;
	await dbDirect.update(search_tasks).set(taskData).where(eq(search_tasks.id, ctx.searchTaskId));

	// Auth-block backoff / recovery, on the run's outcome. Runs last because it
	// may rewrite `status_message` with the block explanation, which the update
	// above would otherwise clobber. Best-effort in both directions: the run has
	// already finished either way, and failing to housekeep must not turn a
	// successful import into a failed one.
	if (isTerminal) {
		try {
			if (statusUpdate.status === 'error') {
				await evaluateAuthBlock(ctx.searchTaskId);
			} else {
				await clearAuthBlock(ctx.searchTaskId);
			}
		} catch (err) {
			console.warn(
				`[import] Auth-block check failed for task ${ctx.searchTaskId}:`,
				err instanceof Error ? err.message : err
			);
		}
	}
}

/**
 * Check if the run should stop — either via AbortSignal (instant, from the
 * BullMQ worker) or via the run's status in the database (fallback).
 */
export async function shouldAbortRun(runId: number, signal?: AbortSignal): Promise<boolean> {
	// Fast path: check abort signal (instant, no DB query)
	if (signal?.aborted) {
		log(`🛑 Run ${runId} was cancelled (abort signal)`);
		return true;
	}

	const run = await dbDirect.query.search_task_runs.findFirst({
		where: eq(search_task_runs.id, runId),
		columns: { status: true }
	});

	// Gone with its task: there is nobody to read on for.
	if (!run) {
		log(`🛑 Run ${runId} is gone`);
		return true;
	}

	// If status is "cancelled" or "error" (set by cancel endpoint), abort
	if (run.status !== 'running' && run.status !== 'blocked') {
		log(`🛑 Run ${runId} was cancelled`);
		return true;
	}
	return false;
}

/**
 * The status of a run that finished: how many jobs it brought in, how many
 * failed, how many it skipped because the profile already had them, and how
 * many it left out because their title says a level the profile doesn't want.
 */
export function importOutcomeStatus(
	jobsFound: number,
	jobsFailed: number = 0,
	skippedJobs: number = 0,
	otherLevelJobs: number = 0
): StatusUpdate {
	if (jobsFound === 0) {
		if (otherLevelJobs > 0 && jobsFailed === 0) {
			return {
				status: 'success',
				status_message:
					`Nothing new: ${otherLevelJobs} left out for the level in the title` +
					(skippedJobs > 0 ? `, ${skippedJobs} already imported` : ''),
				last_run_jobs_found: 0,
				last_run: new Date()
			};
		}
		// All jobs already imported — this is a successful run, not a partial failure
		if (skippedJobs > 0) {
			return {
				status: 'success',
				status_message: `All ${skippedJobs} jobs already imported`,
				last_run_jobs_found: 0,
				last_run: new Date()
			};
		}
		return {
			status: 'partial',
			status_message:
				jobsFailed > 0
					? IMPORT_PARTIAL_MESSAGES.someJobsFailed
					: IMPORT_PARTIAL_MESSAGES.noJobsFound,
			last_run_jobs_found: 0,
			last_run: new Date()
		};
	}

	if (jobsFailed > 0) {
		return {
			status: 'partial',
			status_message: IMPORT_PARTIAL_MESSAGES.someJobsFailed,
			last_run_jobs_found: jobsFound,
			last_run: new Date()
		};
	}

	return {
		status: 'success',
		status_message: null,
		last_run_jobs_found: jobsFound,
		last_run: new Date()
	};
}

/**
 * The provider error behind this one: the error itself, or its `cause`.
 *
 * Only one level deep on purpose. A cause chain longer than that means
 * something re-wrapped a wrapper, and following it would start finding
 * failures too far from what actually ended the run to name it.
 */
function llmErrorOf(err: Error): unknown {
	const cause = (err as { cause?: unknown }).cause;
	return err instanceof LLMError || err instanceof SpendBlockedError ? err : cause;
}

/**
 * The status for a run the AI provider ended, or null when it was not that.
 * Read through `cause` as well as the error itself: a run rethrows with its
 * own sentence ("Failed to extract job data: …") and carries the provider's
 * error underneath.
 */
export function llmFailureStatus(err: Error): StatusUpdate | null {
	const llmError = llmErrorOf(err);
	// Theirs to solve, so in its own words. The kind keeps it off the site's record.
	if (llmError instanceof SpendBlockedError) {
		return {
			status: 'error',
			status_message: llmError.message.slice(0, 255),
			failure_kind: 'llm_unavailable'
		};
	}
	if (llmError instanceof LLMQuotaExceededError) {
		return {
			status: 'error',
			status_message: IMPORT_ERROR_MESSAGES.quotaExceeded,
			failure_kind: 'llm_unavailable'
		};
	}
	if (llmError instanceof LLMAuthenticationError) {
		return {
			status: 'error',
			status_message: IMPORT_ERROR_MESSAGES.authFailed,
			failure_kind: 'llm_unavailable'
		};
	}
	if (llmError instanceof LLMRateLimitError) {
		return {
			status: 'error',
			status_message: IMPORT_ERROR_MESSAGES.rateLimited,
			failure_kind: 'llm_unavailable'
		};
	}
	return null;
}

/** The status for a run that failed with no browser involved: the provider, or unknown. */
export function importErrorStatus(error: unknown): StatusUpdate {
	const err = error instanceof Error ? error : new Error(String(error ?? 'unknown'));
	return (
		llmFailureStatus(err) ?? {
			status: 'error',
			status_message: IMPORT_ERROR_MESSAGES.unknown,
			failure_kind: 'unknown'
		}
	);
}

/** The "running" status to set at the start of a run. */
export function getRunningStatus(message?: string): StatusUpdate {
	return { status: 'running', status_message: message ?? null };
}

/** The "idle" status (never run or reset). */
export function getIdleStatus(): StatusUpdate {
	return { status: 'idle', status_message: null };
}

/** The "queued" status for jobs waiting in the queue. */
export function getQueuedStatus(): StatusUpdate {
	return { status: 'queued', status_message: 'Waiting in queue' };
}
