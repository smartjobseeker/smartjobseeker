/**
 * The current run's logger — convenience wrapper around ./run-logger.
 *
 * Provides module-level state so helpers don't need to thread a
 * logger/runId through every call. Set the run logger via setRunLogger()
 * at the start of each run.
 *
 * Four log levels matching the dashboard filter:
 * - logError: failures that stop or skip a job/page
 * - logWarn: non-fatal issues (timeouts, fallbacks, retries)
 * - log: standard progress messages (info level)
 * - logDebug: verbose details (per-card listings, HTML sizes, element dumps)
 *
 * Each helper accepts an optional `LogOptions` second arg for metadata and
 * audience routing. step_id is picked up from the run logger's step-id source
 * without explicit threading.
 */

import { createRunLogger, type LogOptions } from './run-logger.ts';

let currentLogger: ReturnType<typeof createRunLogger> | null = null;

export function setRunLogger(runId: number | null): void {
	currentLogger = runId ? createRunLogger(runId) : null;
}

/** Info — standard progress (clicking, extracting, navigating) */
export function log(msg = '', opts?: LogOptions): void {
	console.log(msg);
	currentLogger?.info(msg, opts);
}

/** Warning — non-fatal issues (timeouts, fallbacks, no content) */
export function logWarn(msg = '', opts?: LogOptions): void {
	console.warn(msg);
	currentLogger?.warn(msg, opts);
}

/** Error — failures that stop or skip processing */
export function logError(msg = '', opts?: LogOptions): void {
	console.error(msg);
	currentLogger?.error(msg, opts);
}

/** Debug — verbose detail (element dumps, HTML sizes, per-card listings) */
export function logDebug(msg = '', opts?: LogOptions): void {
	console.log(msg);
	currentLogger?.debug(msg, opts);
}

/**
 * Returns a `.catch` handler for fire-and-forget DB writes that should
 * not abort the run but whose failures shouldn't be silently swallowed.
 * Logs as a warning so DB outages and constraint violations remain visible.
 *
 * Usage: `markItemSkipped(...).catch(logBgFailure("markItemSkipped"))`
 */
export function logBgFailure(context: string): (err: unknown) => void {
	return (err) => {
		const msg = err instanceof Error ? err.message : String(err);
		logWarn(`   ⚠️  ${context} failed (background): ${msg}`);
	};
}
