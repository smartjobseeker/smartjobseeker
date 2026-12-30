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

/** A pause this long ends a session. Shorter ones fall in the middle of a sentence. */
export const SESSION_GAP_MS = 15 * 1000;

/** And so does its age, so typing on without a pause loses a minute at most. */
export const SESSION_MAX_MS = 60 * 1000;

/** Below this a text is a stray key or the start of a word, not worth a version. */
const MIN_REPLACED_CHARS = 3;

/** How many characters of a text are still at its start and its end after a save. */
function charsKept(before: string, after: string): number {
	const most = Math.min(before.length, after.length);
	let start = 0;
	while (start < most && before[start] === after[start]) start++;
	let end = 0;
	while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++;
	return start + end;
}

/**
 * Whether a save took away more than half of a text, or put another in its place.
 *
 * That starts a new session whatever the clock says. Selecting everything and
 * hitting a key is the accident this history is for, and it can come a minute
 * after the text was written: joined to that session, the text would be nowhere.
 * The length says nothing here, since what is typed over it can be as long.
 */
export function replacedMost(before: unknown, after: unknown): boolean {
	if (typeof before !== 'string' || before.length < MIN_REPLACED_CHARS) return false;
	return charsKept(before, typeof after === 'string' ? after : '') < before.length / 2;
}

/** Whether a save at `at` is soon enough to join a session. */
export function withinSession(session: { startedAt: Date; lastAt: Date }, at: Date): boolean {
	return (
		at.getTime() - session.lastAt.getTime() < SESSION_GAP_MS &&
		at.getTime() - session.startedAt.getTime() < SESSION_MAX_MS
	);
}

/**
 * Whether a save is a step of its own, however soon it follows another.
 *
 * A restore is, and so is a press on Save: a form without auto-save writes when
 * the user says so, so what it replaced was finished and not half typed.
 */
export function standsApart(target: { restored?: boolean; saved?: boolean }): boolean {
	return Boolean(target.restored || target.saved);
}
