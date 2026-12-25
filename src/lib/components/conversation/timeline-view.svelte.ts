/**
 * What of the timeline is on screen: whether earlier turns are folded away,
 * which versions show their changes, and what happens when a version arrives
 * that this page did not write.
 *
 * Call it while the component sets up. It owns effects.
 */
import { tick, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { afterNavigate, refreshAll } from '$app/navigation';
import { onLiveChange, watchLive } from '#lib/components/live-updates.svelte.ts';
import { followsAppliedChanges } from '#lib/components/applied-change-editors.ts';
import type { TimelineHost } from './timeline-host';
import type { TimelineTurns } from './timeline-turns.svelte';
import type { TimelineVersions } from './timeline-versions.svelte';

export function timelineView(
	host: TimelineHost,
	versions: TimelineVersions,
	turns: TimelineTurns,
	/** The version being edited, by its place in the conversation. */
	editingIndex: () => number | null
) {
	const canCollapse = $derived(versions.hiddenTurns > 0);
	let userExpanded = $state(false);
	const collapsed = $derived(canCollapse && !userExpanded);

	// Versions (by versionId) showing their diff against the one before. Only
	// "Show changes" opens one. A small change used to open its own diff, and a
	// text being polished changes a little each turn, so the version you came to
	// read arrived as insertions and strikethroughs. Keyed by id, not position, so
	// a version written after a rewind never inherits its predecessor's toggle.
	const diffShown = new SvelteSet<number>();

	/*
	 * Versions written elsewhere.
	 *
	 * A connected app writes a version (`add_text_version`) while this page is
	 * open beside it, usually because the applicant asked it to and is waiting to
	 * read the result. The live stamp's `applied` part moves when it lands, so
	 * the page reloads then instead of on a refresh, and asks quickly while it is
	 * open. A page whose editors already follow applied changes is reloaded by
	 * the dashboard layout, so it is left to that.
	 *
	 * Not in the middle of an edit or a turn: a version arriving under an inline
	 * edit turns its Save into "replacing later ones", and a turn reloads by
	 * itself when it ends. The reload waits for either to finish.
	 */
	watchLive();
	let reloadWaiting = $state(false);
	onLiveChange('applied', () => {
		if (!followsAppliedChanges()) reloadWaiting = true;
	});
	$effect(() => {
		if (!reloadWaiting || editingIndex() !== null || turns.busy) return;
		reloadWaiting = false;
		void refreshAll();
	});

	/*
	 * A version that arrives while the page is open, and that this page did not
	 * write, opens with its changes showing: it is news, and what changed is the
	 * question it raises. One this page wrote (a turn, an edit, a save) arrives
	 * while `busy` and opens as it always did, as the text. Another text opened
	 * on the same page brings a list holding none of the versions known so far,
	 * and none of it is news.
	 */
	// Read when the list changes, never rendered: a SvelteSet here would make the
	// effect below depend on the set it adds to.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const knownVersions = new Set<number>(untrack(() => host.conversation.map((e) => e.versionId)));
	$effect(() => {
		const arrived = host.conversation.filter((e) => !knownVersions.has(e.versionId));
		if (arrived.length === 0) return;
		const anotherText = arrived.length === host.conversation.length;
		for (const e of arrived) knownVersions.add(e.versionId);
		if (anotherText || untrack(() => turns.busy)) return;

		let opened = false;
		for (const e of arrived) {
			const index = host.conversation.indexOf(e);
			if (e.content && versions.getPreviousContent(index) !== null) {
				diffShown.add(e.versionId);
				opened = true;
			}
		}
		if (opened) void showArrival();
	});

	/** Bring the new version into view, unless the user is typing somewhere. */
	async function showArrival() {
		await tick();
		const focused = document.activeElement;
		const typing =
			focused instanceof HTMLInputElement ||
			focused instanceof HTMLTextAreaElement ||
			(focused instanceof HTMLElement && focused.isContentEditable);
		if (typing || editingIndex() !== null) return;
		turns.lastEntryEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	// Scroll to last entry on page load / navigation
	afterNavigate(async () => {
		await tick();
		turns.lastEntryEl?.scrollIntoView({ block: 'start' });
	});

	function toggleDiff(versionId: number) {
		if (diffShown.has(versionId)) diffShown.delete(versionId);
		else diffShown.add(versionId);
	}

	return {
		get userExpanded() {
			return userExpanded;
		},
		set userExpanded(value) {
			userExpanded = value;
		},
		get canCollapse() {
			return canCollapse;
		},
		get collapsed() {
			return collapsed;
		},
		diffShown,
		toggleDiff
	};
}

export type TimelineView = ReturnType<typeof timelineView>;
