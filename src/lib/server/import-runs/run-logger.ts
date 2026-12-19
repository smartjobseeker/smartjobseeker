/**
 * Run Logger
 *
 * The log of an import run, as the task page shows it: rows in `scraper_logs`
 * with emoji stripped. Console output is handled by callers directly.
 *
 * Usage:
 * - A run's own code: createRunLogger(runId) for DB-logged milestones
 * - Deeper helpers: import from ./run-log, which wraps this logger with
 *   module-level state so runId doesn't need to be threaded through every
 *   function call
 */

import { dbDirect } from '#lib/server/db/index.ts';
import { scraper_logs } from '#lib/server/db/schema.ts';

/**
 * Where a log row finds the step it belongs to. None by default; an import
 * that groups its log into steps sets its own (`setStepIdSource`).
 */
let stepIdSource: () => number | null = () => null;

export function setStepIdSource(source: () => number | null): void {
	stepIdSource = source;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogAudience = 'dev' | 'user';

export interface LogOptions {
	/** Filename of a captured debug screenshot to attach to this log row. */
	screenshotPath?: string | null;
	/** Free-form structured payload stored alongside the message. */
	metadata?: Record<string, unknown>;
	/** Intended consumer: 'dev' (staff debug view) or 'user' (customer UI). Defaults to 'dev'. */
	audience?: LogAudience;
}

// Emoji/decoration prefixes — stripped from DB messages for cleaner dashboard display.
//
// Any pictograph, not a list of them. The list this replaced had no `u` flag,
// so its class held UTF-16 halves rather than emoji: an emoji missing from it
// lost only its first half, and stripInvalidUnicode below then wrote "�" in
// place of the orphaned second. 3,831 dev log rows read "� Saving job..." and
// the like by 2026-09-23. The skin-tone modifier, zero-width joiner and
// variation selector come along so a composed emoji goes whole.
const EMOJI_PREFIX = /^[\uFE0F\s═─[\]✓↑\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D]+\s*/u;

function stripInvalidUnicode(str: string): string {
	// Remove lone surrogates (unpaired high/low surrogates) that break JSON serialization
	return str.replace(
		/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
		'�'
	);
}

function cleanForDb(msg: string): string {
	return stripInvalidUnicode(msg.replace(EMOJI_PREFIX, '').trim());
}

/**
 * Write a log message to the database for a specific run.
 * Strips emoji prefixes for cleaner dashboard display.
 * Skips empty messages after cleaning.
 *
 * Reads the current step id from the step-id source, so a log emitted inside
 * a step of an import that keeps steps belongs to that step.
 */
export function logToDb(
	level: LogLevel,
	message: string,
	runId: number,
	options: LogOptions = {}
): void {
	const cleaned = cleanForDb(message);
	if (!cleaned) return;
	const stepId = stepIdSource();
	writeToDatabase(level, cleaned, runId, stepId, options).catch((err) => {
		console.error('Failed to write log to database:', err);
	});
}

async function writeToDatabase(
	level: LogLevel,
	message: string,
	runId: number,
	stepId: number | null,
	options: LogOptions
): Promise<void> {
	await dbDirect.insert(scraper_logs).values({
		level,
		message,
		run_id: runId,
		screenshot_path: options.screenshotPath ?? null,
		source: 'cloud',
		audience: options.audience ?? 'dev',
		step_id: stepId,
		metadata: options.metadata ?? null
	});
}

/**
 * Create a logger instance bound to a specific run.
 * Writes to DB only — callers handle their own console output.
 *
 * The two-arg form `info(msg, screenshotPath)` is preserved for back-compat.
 * The richer form `info(msg, { metadata, audience })` is preferred for new
 * call sites.
 */
export function createRunLogger(runId: number) {
	const emit = (level: LogLevel) => (message: string, opts?: string | LogOptions | null) => {
		const options: LogOptions =
			typeof opts === 'string' || opts === null || opts === undefined
				? { screenshotPath: typeof opts === 'string' ? opts : null }
				: opts;
		logToDb(level, message, runId, options);
	};
	return {
		debug: emit('debug'),
		info: emit('info'),
		warn: emit('warn'),
		error: emit('error')
	};
}
