import { onDestroy } from 'svelte';

/**
 * The editors on the open page that start from `data` once and own their
 * values from then on, so that a change applied by an agent mounts the page
 * again. Why, and what the dashboard layout does with them, is in
 * `applied-change.svelte.ts`.
 *
 * Most editors never call this themselves: an `autoSaveField` or `sectionRows`
 * given `follow` joins on its own, and so does `VersionTags` given `stored`,
 * each with `behind` worked out from what it last saved. A page calls it only
 * for values it holds outside those.
 *
 * Kept apart from `applied-change.svelte.ts` so the save helpers can join
 * without importing navigation.
 */

// A registry read when a change lands, never rendered: it needs no reactivity.
// Each entry is an editor's `behind`.
const editors = new Set<() => boolean>();

/**
 * Opt the component being initialised into a fresh mount of its page after an
 * applied change, for as long as it lives: at once for a proposal applied from
 * the chat panel, and for a change approved anywhere else when `behind` says
 * it reached what the component shows. `behind` is true when the reloaded
 * `data` differs from what the component last saved.
 *
 * Returns the way out, for a caller that goes before its component does (a
 * field destroyed by hand) or has no component at all (a test).
 */
export function remountOnAppliedChange(behind: () => boolean): () => void {
	// Wrapped, so one function registered twice is still two entries.
	const editor = () => behind();
	editors.add(editor);
	const leave = () => void editors.delete(editor);
	try {
		onDestroy(leave);
	} catch {
		// Not in component init: the caller owns `leave`.
	}
	return leave;
}

/** Whether the open page has an editor that follows applied changes. */
export function followsAppliedChanges(): boolean {
	return editors.size > 0;
}

/** Whether a change approved elsewhere reached an editor on the open page. */
export function editorBehind(): boolean {
	return [...editors].some((behind) => behind());
}
