import { tick } from 'svelte';
import { refreshAll } from '$app/navigation';
import { translations } from '#lib/stores/translations.svelte.ts';
import { editorBehind, followsAppliedChanges } from './applied-change-editors.ts';
import { onLiveChange, watchLive } from './live-updates.svelte.ts';

/**
 * Mounting an editor again after the assistant's change to it is applied.
 *
 * `ProposalCard` applies an edit the assistant proposed and then reloads `data`
 * with `refreshAll()`, because the page behind the chat panel is very often
 * the record that just changed. That is enough for a page which derives what it
 * shows from `data`. It is not enough for an auto-saving editor: those seed
 * their fields, the fields' auto-save baselines and their row stores from
 * `data` once, at mount, and own them from then on. After an applied proposal
 * such a page went on showing the old value, and an edit to it was then
 * refused by the `expected` check, or, where a save sends no `expected`,
 * quietly wrote the old value back.
 *
 * Re-seeding every field, baseline and store in step with a new `data` is a lot
 * of machinery to get right for a rare moment, and the page already has one
 * correct way to start from `data`: being mounted. So an editor opts in while
 * it initialises (`applied-change-editors.ts`), and after an applied proposal
 * the dashboard layout mounts it again. A page that follows `data` by itself,
 * or holds unsaved text in an explicit form (a story, a letter), does not opt
 * in, and a proposal applied from the panel leaves it alone.
 *
 * Opting in is mostly not the page's job. An `autoSaveField` or `sectionRows`
 * given `follow`, which reads the stored value out of the page's `data`, joins
 * by itself; so does `VersionTags` given `stored`. A page calls
 * `remountOnAppliedChange` only for what it holds outside those.
 *
 * ## Changes approved somewhere else
 *
 * The chat panel is not the only place a change is approved. An agent connected
 * over MCP files a request, the user approves it in another tab or on their
 * phone, and this tab learns of it only from the live stamp (`applied`, see
 * `live-stamp.ts`). By then the user may be typing here, so the remount waits
 * for a quiet moment:
 *
 * - The stamp moves for any change to the profile, most of them to records this
 *   page does not show. Each editor says whether it is `behind`: what it last
 *   saved, against the freshly loaded `data`. The page is remounted only when
 *   one says so. Remounting on every change would also throw away what lives only in
 *   the page: an expanded card, a half-read suggestion.
 * - Not while a field has an edit waiting or in flight: remounting destroys the
 *   field, and a debounced save with it. Once it has landed the page is
 *   remounted, with the focus and the caret put back where they were.
 * - Not over a save the server refused either. If the agent changed the very
 *   text being typed, the save comes back as a conflict (`updateRow`'s
 *   `expected`), and remounting would silently throw the user's words away.
 *   The layout offers the current version instead, as a button.
 *
 * ## Pages without such an editor
 *
 * One that shows `data` as it is needs no remount, only the reload, and calls
 * `reloadOnAppliedChange` for it: a text's versions, and the lists of texts.
 */

let epoch = $state(0);
let waiting = $state(false);

/** Call once `data` holds the applied change, i.e. after `refreshAll()`. */
export function afterAppliedChange(): void {
	if (followsAppliedChanges()) epoch++;
	// A change can carry translations too (`profile.summary.nl`), and the
	// language tabs read those from one store loaded once per visit rather than
	// from `data`. Re-read it wherever a page has loaded it, or the Dutch tab
	// goes on showing the old text beside the new English.
	if (translations.loaded) void translations.reload();
}

/** What the dashboard layout keys its page on. */
export function appliedChangeEpoch(): number {
	return epoch;
}

/**
 * The live stamp says an agent's change landed: reload `data`, and if it
 * reached the open editor, mark the page as waiting for its remount.
 */
export async function followAppliedChange(): Promise<void> {
	if (!followsAppliedChanges()) return;
	await refreshAll();
	await tick();
	if (editorBehind()) waiting = true;
	if (translations.loaded) void translations.reload();
}

/**
 * Reload `data` when an agent's change lands, within seconds, for as long as the
 * component calling this lives. For what is drawn from `data` and holds none of it:
 * an editor that does is mounted again instead (`remountOnAppliedChange`), and a
 * page that has one is left to the dashboard layout, which reloads it too.
 *
 * While `hold` is true the reload waits: a turn that reloads by itself, or a list
 * being dragged into another order.
 */
export function reloadOnAppliedChange(hold: () => boolean = () => false): void {
	watchLive();
	let due = $state(false);
	onLiveChange('applied', () => {
		if (!followsAppliedChanges()) due = true;
	});
	$effect(() => {
		if (!due || hold()) return;
		due = false;
		void refreshAll();
	});
}

/** Whether the open page is behind a change and has not been remounted yet. */
export function appliedChangeWaiting(): boolean {
	return waiting;
}

/**
 * Mount the page again, from the `data` that holds the change. The layout calls
 * this once no field is saving, or when the user asks for the current version
 * over an edit the server refused.
 */
export async function remountForAppliedChange(): Promise<void> {
	waiting = false;
	const restoreFocus = rememberFocus();
	epoch++;
	await tick();
	restoreFocus();
}

/**
 * Where the caret is, so a remount does not take it away.
 *
 * The new page is the same page with the same fields in the same order, so
 * the field is found again by its position among the page's inputs: ids are
 * per component instance and come back different.
 */
function rememberFocus(): () => void {
	const main = document.querySelector('main');
	const el = document.activeElement;
	if (
		!main ||
		!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ||
		!main.contains(el)
	) {
		return () => {};
	}
	const index = [...main.querySelectorAll('input, textarea')].indexOf(el);
	const { tagName, selectionStart, selectionEnd, scrollTop } = el;

	return () => {
		if (document.activeElement && document.activeElement !== document.body) return;
		const next = main.querySelectorAll('input, textarea')[index];
		if (!(next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement)) return;
		if (next.tagName !== tagName) return;
		next.focus({ preventScroll: true });
		next.scrollTop = scrollTop;
		if (selectionStart === null) return;
		try {
			next.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
		} catch {
			// An input type without a caret (date, number): focus is enough.
		}
	};
}
