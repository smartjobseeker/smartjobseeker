/**
 * Reading a field change: which ones need a diff, and what the diff found.
 *
 * The engine is `word-diff.ts`; this is the layer that decides what to do with
 * it, and it exists because three surfaces were answering that question and
 * only one of them was answering it well. The chat's proposal card had all of
 * this inline; `/data/ai-changes` — the surface where a Tier 2 change is
 * actually approved — hand-rolled `old → new` in two places and showed a
 * 5,000-character description twice over to say four words had moved.
 *
 * The server has its own rendering of the same decision for readers that cannot
 * display markup (`ai-chat/proposal-summary.ts`). That one is deliberately a
 * sibling rather than a caller: the shapes it emits are lines of text, not
 * segments, and collapsing them would make one of the two worse.
 */

import {
	computeDiff,
	diffBothWays,
	isSmallDiff,
	type DiffSegment,
	type SplitDiff
} from './word-diff';

/**
 * Above this, a value is summarised rather than shown — and is a candidate for
 * a diff, because it is no longer readable at a glance either way.
 *
 * Kept equal to `proposal-summary.ts`'s constant of the same name on purpose:
 * the two renderings disagreeing about which fields are "long" would show a
 * different set of changes in the browser than in a tool result.
 */
export const LONG_VALUE_CHARS = 120;

/** How much of a short value may change before old → new reads better than a diff. */
export const SHORT_DIFF_MAX_CHANGED = 0.5;

export interface FieldChange {
	field: string;
	label: string;
	from: string;
	to: string;
	/**
	 * A reorder's lists, for a reader that shows them as lists. A reorder adds
	 * and removes nothing, so a diff of its two orders can only show a move as
	 * an entry deleted in one place and inserted in another, and 17 entries
	 * joined into one string made that a wall of struck-through fragments.
	 * `from` and `to` still carry the names comma-joined, for a reader that
	 * does not know this shape.
	 */
	order?: OrderGroup[];
	/**
	 * The pictures a change adds, takes off or moves, before and after, for a
	 * reader that can show them. A screenshot named "Screenshot 3" says nothing
	 * about which one it is. `from` and `to` still carry the names, for a reader
	 * that does not know this shape.
	 */
	pictures?: { from: ChangePicture[]; to: ChangePicture[] };
	/**
	 * What this one will do, point by point, for a change that is about several
	 * things and not about several fields of one (the imports a request starts).
	 * `to` still carries them joined, for a reader that does not know this shape.
	 */
	facts?: ChangeFact[];
}

export interface ChangeFact {
	label: string;
	value: string;
}

/** One picture in a change's before or after. */
export interface ChangePicture {
	name: string;
	/** A small copy, for the card. */
	thumb: string;
	/** A large one, for when it is clicked. */
	full: string;
	/** The first of a project's screenshots, which stands for the project. */
	cover?: boolean;
	/** What the change adds (in `to`) or takes off (in `from`). */
	changed?: boolean;
}

/** One list a reorder changes, in its new order. */
export interface OrderGroup {
	/** What it sorts within (a role, a skill group), or null when the section is one list. */
	name: string | null;
	entries: OrderEntry[];
}

export interface OrderEntry {
	id: number;
	name: string;
	/** Its place before, counted from 1 within its group. */
	was: number;
}

export interface AnalysedChange {
	change: FieldChange;
	/**
	 * The word diff marked in place, for a change small enough to read that way.
	 * Null otherwise.
	 */
	segments: DiffSegment[] | null;
	/**
	 * Both texts whole, each marked with its half of the diff, for a change too
	 * large to read in place. Null where `segments` is set, and where there was
	 * no old text to set the new one against.
	 */
	split: SplitDiff | null;
}

/** "—" is how an unset value is rendered; as diff input it means empty. */
export const asText = (value: string) => (value === '—' ? '' : value);

/**
 * Rows whose real content a summary would hide. Short ones are shown whole —
 * as a diff where the edit is small, see `inlineDiff`.
 */
export function isLong(change: { from: string; to: string }): boolean {
	return change.from.length > LONG_VALUE_CHARS || change.to.length > LONG_VALUE_CHARS;
}

/**
 * The inline diff for a short change, or null when old → new reads better.
 *
 * Short values are where a diff is both cheapest and most needed: two lines of
 * text, and the edit is usually one word — "regression" → "regressions", a
 * dropped "+", one letter of a product name. Old-struck-through → new leaves
 * the reader to find that word by eye; the diff points at it.
 *
 * Null for a long value (those get the on-demand panel, see `analyseChanges`),
 * for a value being set or cleared (nothing to compare), and for a rewrite —
 * once less than half of it is unchanged, old → new reads better than a
 * stripe of every word removed and every word added. That is a looser line
 * than the panel's 30%, on purpose: in a one-line value a single changed word
 * is already 40% of the characters, and the queue this was calibrated on
 * split cleanly — grammar fixes at 2–16%, rewordings at 33–49% that still
 * read well marked in place, rewrites at 60% and up.
 *
 * Cheap enough to call eagerly, unlike `analyseChanges`: the LCS matrix for
 * two 120-character values is a few hundred cells.
 */
export function inlineDiff(change: { from: string; to: string }): DiffSegment[] | null {
	if (isLong(change)) return null;
	const from = asText(change.from);
	const to = asText(change.to);
	if (!from || !to) return null;
	const segments = computeDiff(from, to);
	return isSmallDiff(segments, SHORT_DIFF_MAX_CHANGED) ? segments : null;
}

/**
 * A short rewrite as its two texts, each marked with its half of the diff: the
 * words that go in red in the old one, the words that arrive in green in the
 * new one. For the short change `inlineDiff` declines because too much of it
 * changed, and only where there is an old value to set the new one against.
 *
 * This replaces "old struck through → new" on one line. Two sentences of a
 * hundred-odd characters each ran together into one paragraph, the arrow lost
 * somewhere in the middle, and the old one could not be read for the line
 * through it, though reading it is how a reviewer sees what the rewrite drops.
 */
export function shortSplit(change: { from: string; to: string }): SplitDiff | null {
	if (isLong(change)) return null;
	const from = asText(change.from);
	const to = asText(change.to);
	if (!from || !to) return null;
	const { before, after } = diffBothWays(from, to);
	return { before, after };
}

/** A value as it reads in a one-line list: itself, or its shape. */
export function summarizeValue(value: string): string {
	if (value === '—' || value === '') return 'empty';
	if (value.length <= LONG_VALUE_CHARS) return value;
	return `${value.length.toLocaleString()} characters`;
}

/**
 * How much shorter the replacement is, when it is materially shorter.
 *
 * Said out loud rather than left to be worked out from two character counts
 * either side of an arrow. A replacement shorter than what it replaces is the
 * one shape of edit whose loss is invisible: the new text reads perfectly well,
 * and nothing about it says what used to be there.
 */
export function shrinkage(change: { from: string; to: string }): number {
	if (!isLong(change) || change.from === '—') return 0;
	return Math.max(0, change.from.length - change.to.length);
}

/**
 * Each long change, diffed once, and shown in whichever form reads.
 *
 * A tweak gets the word diff inline — the same threshold the version editors
 * use. A rewrite gets the two texts side by side, each marked with its own half
 * of the diff, because marking both in one text interleaves every word deleted
 * with every word added into a stripe that hides the very thing the user opened
 * this to read.
 *
 * This used to show a rewrite as the new text alone, plus a list of the long
 * runs it removed. The list was added for a measured failure — asked to combine
 * a job posting with a second one pasted into the chat, the assistant returned a
 * merge 950 characters SHORTER than the description it replaced, and nothing
 * said a paragraph had gone — but a reader of it saw fragments of a text they
 * could not see whole. The old text in full, with what went marked in it, shows
 * the same loss in the place it was lost.
 *
 * **Call this lazily.** The LCS builds a full (m+1)x(n+1) matrix of words, so a
 * pair of 5,000-word texts is 25 million cells on the main thread. The chat
 * runs it per expanded card; the approvals page can have dozens of requests on
 * screen at once, and running it for all of them to render nothing is the
 * difference between a page and a stall.
 */
export function analyseChanges(changes: FieldChange[]): AnalysedChange[] {
	return changes.map((change) => {
		const from = asText(change.from);
		// A value arriving where there was none has no before to set it against.
		if (!from) return { change, segments: null, split: null };

		const { inline, before, after } = diffBothWays(from, asText(change.to));
		return isSmallDiff(inline)
			? { change, segments: inline, split: null }
			: { change, segments: null, split: { before, after } };
	});
}
