/**
 * What the versions of a text say about it: their numbers, which one is the
 * text now, which wait for the user, and which are folded away.
 */
import {
	isUnread,
	liveVersion,
	markedEntries,
	APP_SOURCE,
	waitingVersions,
	workingVersion
} from '#lib/texts/text-marks.ts';
import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
import type { TimelineHost } from './timeline-host';

export function timelineVersions(host: TimelineHost) {
	// Whether an AI thread exists to follow up on. Drives the composer's button
	// row: no thread → the two starting steps; thread → send a message.
	const hasThread = $derived(host.aiChatId !== null);

	// Whether this component's own AI steps show; see `onAskAssistant`.
	const ownAi = $derived(!host.onAskAssistant);
	const saveAndReviewLabel = $derived(ownAi ? 'Save & AI review' : 'Save & review with assistant');

	// Compute version numbers: only entries with content get a version number
	const entryVersionNums = $derived.by(() => {
		const nums: number[] = [];
		let ver = 1;
		for (const entry of host.conversation) {
			if (entry.content) {
				nums.push(ver);
				ver++;
			} else {
				nums.push(0); // no version for advice-only entries
			}
		}
		return nums;
	});

	// Index of the latest content-bearing version — the "delete response" trash
	// lives on it so rewinding steps back one turn at a time.
	const lastContentIndex = $derived.by(() => {
		let idx = -1;
		host.conversation.forEach((e, i) => {
			if (e.content) idx = i;
		});
		return idx;
	});

	// The version that is the text, where versions carry marks, and the newest one
	// when that is a later draft: copying would not give what was written last.
	const marked = $derived(host.onMarkVersion ? markedEntries(host.conversation) : []);
	const live = $derived(liveVersion(marked));
	const indexOf = (version: { id: number } | null | undefined) =>
		host.conversation.findIndex((e) => e.versionId === version?.id);
	const newerDraft = $derived.by(() => {
		const at = indexOf(live);
		return live && (live.final || live.sent_on) && at < lastContentIndex
			? {
					text: entryVersionNums[at],
					mark: live.final ? 'final' : 'sent',
					draft: entryVersionNums[lastContentIndex]
				}
			: null;
	});

	// The version that was final until the user went on after it.
	const reopened = $derived.by(() => {
		if (!live || live.final || live.sent_on) return null;
		const was = host.conversation.findLastIndex((e) => e.wasFinal);
		const at = indexOf(live);
		return was !== -1 && was < at
			? { was: entryVersionNums[was], now: entryVersionNums[at] }
			: null;
	});

	// What an AI wrote that the user has not said yes to, and the version a change or a
	// review is of. That can be one of the assistant's own, never a connected app's.
	const waiting = $derived(waitingVersions(marked).map((v) => v.id));
	const workingIndex = $derived(
		host.onMarkVersion ? indexOf(workingVersion(marked)) : lastContentIndex
	);
	const newestWaiting = $derived(
		host.conversation.findLast((e) => waiting.includes(e.versionId)) ?? null
	);
	const writer = $derived(
		newestWaiting?.type === APP_SOURCE ? 'A connected app' : ownAi ? 'The AI' : 'Your assistant'
	);

	// The application went out, and this text was there and still only an AI's word
	// for it. A draft written after that day cannot have gone out with it.
	const notMarkedSent = $derived.by(() => {
		if (!host.onMarkVersion || !host.sentByHand || !host.applicationSentOn) return null;
		if (!live?.undecided || live.sent_on) return null;
		const entry = host.conversation[indexOf(live)];
		// Made for one comparison and dropped, never rendered.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const written = entry?.date ? new Date(entry.date).toISOString().slice(0, 10) : '';
		return written <= host.applicationSentOn ? entry : null;
	});
	const unread = (entry: ConversationEntry) =>
		!!host.onMarkVersion &&
		isUnread({
			id: entry.versionId,
			final: entry.final,
			sent_on: entry.sentOn,
			waiting: entry.waiting
		});

	/** Whether this entry or a later one was sent. A delete would take it along. */
	const sentFrom = (entryIndex: number) =>
		!!host.onMarkVersion && host.conversation.slice(entryIndex).some((e) => e.sentOn);

	// Nothing written yet: the assistant offers to start it.
	const assistantStarts = $derived(
		!ownAi && lastContentIndex === -1 && !host.currentContent?.trim()
	);

	// Collapse: when there are earlier turns before the latest version (advice
	// replies and older versions both count), hide them by default and show only
	// the latest version + anything after it. While a version waits, the text it
	// would replace stays in view too, and so does what a connected app wrote: the
	// assistant's later version was not made from that one.
	const alwaysShown = (entry: ConversationEntry) =>
		waiting.length > 0 &&
		(entry.versionId === live?.id ||
			(entry.type === APP_SOURCE && waiting.includes(entry.versionId)));
	const hiddenTurns = $derived(
		host.conversation.filter((e, i) => i < lastContentIndex && !alwaysShown(e)).length
	);

	function getPreviousContent(entryIndex: number): string | null {
		for (let i = entryIndex - 1; i >= 0; i--) {
			if (host.conversation[i].content) return host.conversation[i].content!;
		}
		return null;
	}

	/** The newest entry on the page, of any kind; see `onSaveVersion` in timeline-host.ts. */
	const lastShownId = $derived(host.conversation.at(-1)?.versionId);

	/** How many versions a delete from this entry takes with it. */
	function versionsRemovedFrom(entryIndex: number): number {
		let n = 0;
		for (let i = entryIndex; i < host.conversation.length; i++) {
			if (host.conversation[i].content) n++;
		}
		return n;
	}

	return {
		get hasThread() {
			return hasThread;
		},
		get ownAi() {
			return ownAi;
		},
		get saveAndReviewLabel() {
			return saveAndReviewLabel;
		},
		get entryVersionNums() {
			return entryVersionNums;
		},
		get lastContentIndex() {
			return lastContentIndex;
		},
		get lastShownId() {
			return lastShownId;
		},
		get live() {
			return live;
		},
		get newerDraft() {
			return newerDraft;
		},
		get reopened() {
			return reopened;
		},
		get waiting() {
			return waiting;
		},
		get workingIndex() {
			return workingIndex;
		},
		get writer() {
			return writer;
		},
		get notMarkedSent() {
			return notMarkedSent;
		},
		get assistantStarts() {
			return assistantStarts;
		},
		get hiddenTurns() {
			return hiddenTurns;
		},
		indexOf,
		unread,
		sentFrom,
		alwaysShown,
		getPreviousContent,
		versionsRemovedFrom
	};
}

export type TimelineVersions = ReturnType<typeof timelineVersions>;
