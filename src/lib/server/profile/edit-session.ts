/**
 * Which saves of a field belong to one editing session.
 *
 * Fields save at every pause in typing, so an afternoon on one text is dozens
 * of writes, and a history of all of them is a list of half-typed sentences.
 * One session is one step back: the text as it stood before it began
 * (`planning/FIELD-HISTORY.md` in sjs-ops).
 *
 * The change log applies this as it writes, and the field history once more as
 * it reads, because rows from before sessions existed are one per save.
 */

/** A longer pause than this ends a session. */
export const SESSION_GAP_MS = 10 * 60 * 1000;

/** And so does its age, so a long afternoon of writing keeps a few steps. */
export const SESSION_MAX_MS = 60 * 60 * 1000;

/** Below this a text is too short for "most of it" to mean anything. */
const MIN_REPLACED_CHARS = 10;

/**
 * Whether a save took away more than half of a text.
 *
 * That starts a new session whatever the clock says. Selecting everything and
 * hitting a key is the accident this history is for, and it can come a minute
 * after the text was written: joined to that session, the text would be nowhere.
 */
export function replacedMost(before: unknown, after: unknown): boolean {
	if (typeof before !== 'string' || before.length < MIN_REPLACED_CHARS) return false;
	const left = typeof after === 'string' ? after.length : 0;
	return left < before.length / 2;
}

/** Whether a save at `at` is soon enough to join a session. */
export function withinSession(session: { startedAt: Date; lastAt: Date }, at: Date): boolean {
	return (
		at.getTime() - session.lastAt.getTime() < SESSION_GAP_MS &&
		at.getTime() - session.startedAt.getTime() < SESSION_MAX_MS
	);
}
