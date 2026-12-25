/**
 * One step at a time on a text: whether one is running, what went wrong with the
 * last, and what is typed for the AI. A step is a callback of the page.
 */
import { tick } from 'svelte';
import type { VersionMark } from '#lib/texts/text-marks.ts';
import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
import type { AssistantRequest } from '#lib/texts/assistant-requests.ts';
import type { TimelineHost } from './timeline-host';

type BusyMode = 'generate' | 'advice' | 'auto' | 'followup' | 'review' | 'apply';

export function timelineTurns(host: TimelineHost) {
	// AI orchestration state (owned here; callbacks are awaited through run()).
	let busy = $state(false);
	let busyMode = $state<BusyMode | null>(null);
	let aiError = $state<string | null>(null);
	let feedbackText = $state('');

	// Feedback editing state
	let editingFeedbackIndex = $state<number | null>(null);
	let editingFeedbackText = $state('');

	// Scroll target
	let lastEntryEl = $state<HTMLElement | null>(null);

	/**
	 * Run one host callback with the shared busy/scroll/error choreography.
	 * The callback persists + invalidates; on failure it throws a message.
	 */
	async function run(mode: BusyMode, fn: () => Promise<void>, { scroll = true } = {}) {
		busy = true;
		busyMode = mode;
		aiError = null;
		try {
			await fn();
			await tick();
			if (scroll) lastEntryEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		} catch (e) {
			aiError = e instanceof Error && e.message ? e.message : 'Network error. Please try again.';
		} finally {
			busy = false;
			busyMode = null;
		}
	}

	/** The version stays in view: marking one is not about the newest. */
	const markVersion = (entry: ConversationEntry, mark: VersionMark) =>
		run('followup', () => host.onMarkVersion!(entry.versionId, mark), { scroll: false });

	/** Not through `run()`: the chat shows the progress, and the page stays usable. */
	async function toAssistant(go: () => Promise<void> | undefined) {
		aiError = null;
		try {
			await go();
		} catch (e) {
			aiError = e instanceof Error && e.message ? e.message : 'Network error. Please try again.';
		}
	}

	const askAssistant = (request: AssistantRequest) =>
		toAssistant(() => host.onAskAssistant?.(request));

	return {
		get feedbackText() {
			return feedbackText;
		},
		set feedbackText(value) {
			feedbackText = value;
		},
		get editingFeedbackIndex() {
			return editingFeedbackIndex;
		},
		set editingFeedbackIndex(value) {
			editingFeedbackIndex = value;
		},
		get editingFeedbackText() {
			return editingFeedbackText;
		},
		set editingFeedbackText(value) {
			editingFeedbackText = value;
		},
		get lastEntryEl() {
			return lastEntryEl;
		},
		set lastEntryEl(value) {
			lastEntryEl = value;
		},
		get busy() {
			return busy;
		},
		get busyMode() {
			return busyMode;
		},
		get aiError() {
			return aiError;
		},
		run,
		markVersion,
		toAssistant,
		askAssistant
	};
}

export type TimelineTurns = ReturnType<typeof timelineTurns>;
