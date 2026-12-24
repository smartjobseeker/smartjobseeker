<script lang="ts">
	/**
	 * Shared conversation-timeline editor for application texts (cover letters and
	 * question answers). Renders the version thread as inline bubbles with
	 * word-level diffs and inline editing.
	 *
	 * The AI steps come one of two ways. With `onAskAssistant` they are the
	 * assistant's, in the chat beside the page, and this component only has
	 * buttons that ask it. Without, it has its own: a message field, a review,
	 * and a followup feedback loop.
	 *
	 * It owns all ephemeral UI state (which version is being edited, diff
	 * show/hide, busy/error, scroll-to-last) and the busy/scroll/error
	 * orchestration. It owns NO persistence: every mutation is delegated to a
	 * callback the host page supplies, which performs the fetch/action and
	 * `refreshAll()`s before resolving. Callbacks throw on failure with a
	 * user-facing message, which this component surfaces.
	 *
	 * It does reload on its own when a connected app writes a version while the
	 * page is open (see "Versions written elsewhere" below). That is reading, not
	 * persistence, and every page that shows a timeline wants it.
	 *
	 * The one thing it does store is the edit in progress, given a `draftSource`:
	 * what is typed is kept as it is typed and opened again on the next visit. A
	 * text has one draft, so only one of the two editors here is open at a time.
	 * A page that can go from one text to another without leaving puts this in a
	 * `{#key}` on the text, or the draft of the one would be typed into the other.
	 */
	import { afterNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faChevronDown,
		faChevronUp,
		faComments,
		faEye,
		faEyeSlash,
		faPaperPlane,
		faPencil,
		faRobot,
		faRotateRight,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import { formatDate, formatDateTimeCompact, type TimeFormat } from '#lib/format-date.ts';
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import { markdownDiff } from '#lib/utils/markdown-diff.ts';
	import { onLiveChange, watchLive } from '#lib/components/live-updates.svelte.ts';
	import { followsAppliedChanges } from '#lib/components/applied-change-editors.ts';
	import {
		isUnread,
		liveVersion,
		markedEntries,
		APP_SOURCE,
		type VersionMark,
		waitingVersions,
		workingVersion
	} from '#lib/texts/text-marks.ts';
	import { sameText } from '#lib/utils/same-text.ts';
	import type { StoredDraft } from '#lib/texts/draft-types.ts';
	import { textDraft, type TextDraftSource } from '#lib/texts/text-draft.svelte.ts';
	import DraftStatus from './DraftStatus.svelte';
	import Card from '../../../routes/(app)/components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import GenerationStatus from '#lib/components/GenerationStatus.svelte';
	import RetrievalSources from './RetrievalSources.svelte';
	import SimpleEditor from '#lib/components/SimpleEditor.svelte';
	import ConfirmModal from '../../../routes/(app)/profile/components/ConfirmModal.svelte';
	import type {
		ConversationEntry,
		DeleteScope,
		TurnLabels
	} from '#lib/server/ai-chat/entity-versions.ts';
	import type { AssistantRequest } from '#lib/texts/assistant-requests.ts';

	type BusyMode = 'generate' | 'advice' | 'auto' | 'followup' | 'review' | 'apply';

	let {
		conversation,
		aiChatId,
		placeholder,
		labels,
		onGenerate,
		onReview,
		onSendFollowup,
		onSaveVersion,
		onApplyVersion,
		onMarkVersion,
		sentByHand = true,
		applicationSentOn = null,
		onDelete,
		onAskAssistant,
		onOpenAssistant,
		currentContent = null,
		applyNoun = 'answer',
		ownVersionEditor = true,
		autoMode = false,
		generating = false,
		draftSource
	}: {
		conversation: ConversationEntry[];
		/**
		 * Null means no AI thread exists yet: the composer offers the two
		 * thread-starting steps (advice / generate) instead of a followup message.
		 */
		aiChatId: number | null;
		/** Placeholder for the "write my own version" editor. */
		placeholder: string;
		/** Human labels per version source (entity-specific wording). */
		labels: TurnLabels;
		/**
		 * Start an AI thread. `instructions` is the applicant's optional brief for
		 * that first turn, typed in the composer — blank runs the plain prompt.
		 */
		onGenerate: (mode: 'generate' | 'advice' | 'auto', instructions?: string) => Promise<void>;
		onReview: (content: string) => Promise<void>;
		/**
		 * Send a message to the AI thread. `mode: 'apply_advice'` marks the text as
		 * the editor's own request ("Write a version from this advice"), which the
		 * server runs like any message but does not record as the applicant's.
		 */
		onSendFollowup: (
			text: string,
			opts: { updateContent: boolean; replaceVersionId?: number; mode?: 'apply_advice' }
		) => Promise<void>;
		onSaveVersion: (content: string, opts: { deleteAfterVersionId?: number }) => Promise<void>;
		/**
		 * Optional: put a version in use as the entity's text without trimming later
		 * versions, for a text that is never finished (a story, a cheat sheet, a
		 * post). When omitted, "Use" is hidden, and so is the badge that says which
		 * version is in use: both hang off this prop.
		 */
		onApplyVersion?: (content: string) => Promise<void>;
		/**
		 * The same for a letter and an answer, whose versions are marked final and
		 * sent instead ($lib/texts/text-marks.ts). Pass one of the two.
		 */
		onMarkVersion?: (versionId: number, mark: VersionMark) => Promise<void>;
		/** Whether "Mark as sent" is here. An email's is on its own page, and logs it. */
		sentByHand?: boolean;
		/**
		 * The day the application this text goes out with was sent, null while it is
		 * not. A draft an AI wrote that nobody used is not marked sent with it when a
		 * connected app set that day, so the page offers to.
		 */
		applicationSentOn?: string | null;
		/**
		 * Optional: remove one entry from the trail, rewinding the thread to just
		 * before it. `scope` is 'response' to drop the AI's reply while keeping the
		 * applicant's message (so it can be edited and sent again), or 'turn' to
		 * drop the whole exchange. Enables the per-entry delete + "regenerate"
		 * affordances; without it the timeline is append-only.
		 */
		onDelete?: (versionId: number, scope: DeleteScope) => Promise<void>;
		/**
		 * Optional: have the assistant do it, in the chat beside the page, whose
		 * versions arrive in this timeline. Takes the place of every AI step of
		 * this component's own (`onGenerate`, `onReview`, `onSendFollowup`), so a
		 * text is written with the AI in one place. Pass it only where the
		 * assistant can write versions (`config.assistantAgent`).
		 */
		onAskAssistant?: (request: AssistantRequest) => Promise<void>;
		/** Optional, with `onAskAssistant`: open the chat for the user to say it themselves. */
		onOpenAssistant?: () => Promise<void>;
		/** The entity's current text, which the version in use is told by. */
		currentContent?: string | null;
		/** Noun for the apply affordance, e.g. "answer". */
		applyNoun?: string;
		/**
		 * Whether the timeline owns the "write / paste my own version" surface. When
		 * false, the host supplies its own manual editor (e.g. the STAR fields on
		 * the story editor) and this component hides its markdown composer + the
		 * per-version inline Edit, so there's one manual surface, not two. AI actions
		 * (advice/generate/send/review) and version history stay. Defaults true —
		 * letters and questions are unaffected.
		 */
		ownVersionEditor?: boolean;
		/**
		 * When true, the pre-thread composer collapses the separate "AI advice" and
		 * "AI generate" buttons into one "Send to AI" that runs the model-decides
		 * `auto` turn (draft vs. advice, per message), plus quick "Write a draft" /
		 * "Get advice" starter chips. When false, the two explicit buttons show (the
		 * pre-pilot behaviour).
		 *
		 * Defaults false, but every caller now passes true — cover letters,
		 * application questions, interview stories and cheat sheets — so the
		 * `false` branch is unreached in the app and only survives as the fallback
		 * for a caller that omits the prop.
		 */
		autoMode?: boolean;
		/**
		 * Whether a generation is currently in flight for this entity, tracked
		 * server-side so it survives a refresh. Shows a resumable "AI is working…"
		 * banner that polls for the result. Independent of the ephemeral `busy`
		 * spinner (which only covers a generation started in THIS tab).
		 */
		generating?: boolean;
		/** Where the edit in progress is kept. Read once, when the timeline mounts. */
		draftSource?: TextDraftSource;
	} = $props();

	// Whether an AI thread exists to follow up on. Drives the composer's button
	// row: no thread → the two starting steps; thread → send a message.
	let hasThread = $derived(aiChatId !== null);

	// Whether this component's own AI steps show; see `onAskAssistant`.
	let ownAi = $derived(!onAskAssistant);
	let saveAndReviewLabel = $derived(ownAi ? 'Save & AI review' : 'Save & review with assistant');

	// Compute version numbers: only entries with content get a version number
	let entryVersionNums = $derived.by(() => {
		const nums: number[] = [];
		let ver = 1;
		for (const entry of conversation) {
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
	let lastContentIndex = $derived.by(() => {
		let idx = -1;
		conversation.forEach((e, i) => {
			if (e.content) idx = i;
		});
		return idx;
	});

	// The version that is the text, where versions carry marks, and the newest one
	// when that is a later draft: copying would not give what was written last.
	let marked = $derived(onMarkVersion ? markedEntries(conversation) : []);
	let live = $derived(liveVersion(marked));
	const indexOf = (version: { id: number } | null | undefined) =>
		conversation.findIndex((e) => e.versionId === version?.id);
	let newerDraft = $derived.by(() => {
		const at = indexOf(live);
		return live && (live.final || live.sent_on) && at < lastContentIndex
			? {
					text: entryVersionNums[at],
					mark: live.final ? 'final' : 'sent',
					draft: entryVersionNums[lastContentIndex]
				}
			: null;
	});

	// What an AI wrote that the user has not said yes to, and the version a change or a
	// review is of. That can be one of the assistant's own, never a connected app's.
	let waiting = $derived(waitingVersions(marked).map((v) => v.id));
	let workingIndex = $derived(onMarkVersion ? indexOf(workingVersion(marked)) : lastContentIndex);
	let newestWaiting = $derived(conversation.findLast((e) => waiting.includes(e.versionId)) ?? null);
	let writer = $derived(
		newestWaiting?.type === APP_SOURCE ? 'A connected app' : ownAi ? 'The AI' : 'Your assistant'
	);

	// The application went out, and this text was there and still only an AI's word
	// for it. A draft written after that day cannot have gone out with it.
	let notMarkedSent = $derived.by(() => {
		if (!onMarkVersion || !sentByHand || !applicationSentOn) return null;
		if (!live?.undecided || live.sent_on) return null;
		const entry = conversation[indexOf(live)];
		const written = entry?.date ? new Date(entry.date).toISOString().slice(0, 10) : '';
		return written <= applicationSentOn ? entry : null;
	});
	const unread = (entry: ConversationEntry) =>
		!!onMarkVersion &&
		isUnread({
			id: entry.versionId,
			final: entry.final,
			sent_on: entry.sentOn,
			waiting: entry.waiting
		});

	/** Whether this entry or a later one was sent. A delete would take it along. */
	const sentFrom = (entryIndex: number) =>
		!!onMarkVersion && conversation.slice(entryIndex).some((e) => e.sentOn);

	const SENT_STAYS =
		'A version you sent would be deleted with this. If it was not sent, press "Not sent" on it first.';

	// Nothing written yet: the assistant offers to start it.
	let assistantStarts = $derived(!ownAi && lastContentIndex === -1 && !currentContent?.trim());

	// Collapse: when there are earlier turns before the latest version (advice
	// replies and older versions both count), hide them by default and show only
	// the latest version + anything after it. While a version waits, the text it
	// would replace stays in view too, and so does what a connected app wrote: the
	// assistant's later version was not made from that one.
	const alwaysShown = (entry: ConversationEntry) =>
		waiting.length > 0 &&
		(entry.versionId === live?.id ||
			(entry.type === APP_SOURCE && waiting.includes(entry.versionId)));
	let hiddenTurns = $derived(
		conversation.filter((e, i) => i < lastContentIndex && !alwaysShown(e)).length
	);
	let canCollapse = $derived(hiddenTurns > 0);
	let userExpanded = $state(false);
	let collapsed = $derived(canCollapse && !userExpanded);

	// Inline edit state: which version index is being edited (null = none).
	let editingIndex = $state<number | null>(null);
	let editContent = $state('');
	// What the inline editor opens with. It reads its text only when it mounts,
	// so `editorMount` moves when a draft from elsewhere takes its place.
	let editSeed = $state('');
	let editorMount = $state(0);
	let isEditing = $derived(editingIndex !== null);
	// A restored edit can be of a version from before the latest one.
	let firstShown = $derived(
		editingIndex === null ? lastContentIndex : Math.min(lastContentIndex, editingIndex)
	);

	// AI orchestration state (owned here; callbacks are awaited through run()).
	let busy = $state(false);
	let busyMode = $state<BusyMode | null>(null);
	let aiError = $state<string | null>(null);
	let feedbackText = $state('');

	// Bottom composer: "write / paste my own version" editor (kept distinct from
	// the chat input so a message to the AI is never mistaken for an answer).
	let composerOpen = $state(false);
	let composerContent = $state('');
	let composerFilled = $derived(composerContent.trim().length > 0);

	// Feedback editing state
	let editingFeedbackIndex = $state<number | null>(null);
	let editingFeedbackText = $state('');

	// Scroll target
	let lastEntryEl = $state<HTMLElement | null>(null);

	// Confirm dialog for saving a previous version (will remove later entries)
	let showOverwriteConfirm = $state(false);
	let pendingOverwrite = $state<{ content: string; versionId: number } | null>(null);

	// Confirm dialog for a delete that takes something worth warning about with it
	// (a version, or the turns recorded after the one being removed).
	let pendingDelete = $state<{
		versionId: number;
		scope: DeleteScope;
		laterTurns: number;
		versions: number;
		keepsMessage: boolean;
	} | null>(null);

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
		if (!reloadWaiting || editingIndex !== null || busy) return;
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
	const knownVersions = new Set<number>(untrack(() => conversation.map((e) => e.versionId)));
	$effect(() => {
		const arrived = conversation.filter((e) => !knownVersions.has(e.versionId));
		if (arrived.length === 0) return;
		const anotherText = arrived.length === conversation.length;
		for (const e of arrived) knownVersions.add(e.versionId);
		if (anotherText || untrack(() => busy)) return;

		let opened = false;
		for (const e of arrived) {
			const index = conversation.indexOf(e);
			if (e.content && getPreviousContent(index) !== null) {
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
		if (typing || editingIndex !== null) return;
		lastEntryEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	// Scroll to last entry on page load / navigation
	afterNavigate(async () => {
		await tick();
		lastEntryEl?.scrollIntoView({ block: 'start' });
	});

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
		run('followup', () => onMarkVersion!(entry.versionId, mark), { scroll: false });

	/** Not through `run()`: the chat shows the progress, and the page stays usable. */
	async function toAssistant(go: () => Promise<void> | undefined) {
		aiError = null;
		try {
			await go();
		} catch (e) {
			aiError = e instanceof Error && e.message ? e.message : 'Network error. Please try again.';
		}
	}

	const askAssistant = (request: AssistantRequest) => toAssistant(() => onAskAssistant?.(request));

	/*
	 * The edit in progress, kept on the server (text-draft.svelte.ts). Opened again
	 * here on the next visit, in the editor it was typed in. One whose version is
	 * gone opens as a text of the user's own, so it is never lost.
	 */
	const loadedDraft = untrack(() => draftSource);
	const draft = loadedDraft
		? textDraft(loadedDraft, async (replaced) => {
				// Saved as a version in another window, or typed onto one from there.
				await refreshAll();
				openDraft(replaced);
			})
		: null;
	if (loadedDraft?.stored) openDraft(loadedDraft.stored);

	function openDraft(stored: StoredDraft | null) {
		const index = stored
			? conversation.findIndex((e) => !!e.content && e.versionId === stored.baseVersionId)
			: -1;
		const inline = index !== -1;
		editingIndex = inline ? index : null;
		editContent = editSeed = inline ? stored!.content : '';
		composerOpen = !!stored && !inline;
		composerContent = composerOpen ? stored!.content : '';
		editorMount++;
	}

	/** An edit changed. One that says what its version says, or nothing, is no draft. */
	function keepEdit() {
		const base = editingIndex === null ? null : conversation[editingIndex];
		if (!base) return;
		draft?.set(
			editChanged && editContent.trim()
				? { content: editContent, baseVersionId: base.versionId }
				: null
		);
	}

	function keepComposer() {
		draft?.set(composerFilled ? { content: composerContent, baseVersionId: null } : null);
	}

	/** Save the text in an editor as a version, which ends its draft. */
	async function saveVersion(content: string, opts: { deleteAfterVersionId?: number } = {}) {
		await draft?.settle();
		await onSaveVersion(content, opts);
		await draft?.finish(content);
	}

	// Asks before typed text is thrown away, now that it outlives the page.
	let confirmDiscard = $state(false);

	function closeEditors() {
		editingIndex = null;
		composerOpen = false;
		composerContent = '';
	}

	function discardDraft() {
		confirmDiscard = false;
		void run('followup', async () => {
			await draft?.discard();
			closeEditors();
		});
	}

	/** Save the user's own text, then have it reviewed, by whichever of the two reviews here. */
	async function saveAndReview(content: string, done: () => void) {
		if (ownAi) {
			await run('review', async () => {
				// Saved on its own first: a review that fails leaves a version, not a
				// draft of one.
				if (!sameText(content, conversation[workingIndex]?.content)) await saveVersion(content);
				done();
				await onReview(content);
			});
			return;
		}
		let saved = false;
		await run('review', async () => {
			await saveVersion(content);
			done();
			saved = true;
		});
		if (saved) await askAssistant('review');
	}

	function getPreviousContent(entryIndex: number): string | null {
		for (let i = entryIndex - 1; i >= 0; i--) {
			if (conversation[i].content) return conversation[i].content!;
		}
		return null;
	}

	function toggleDiff(versionId: number) {
		if (diffShown.has(versionId)) diffShown.delete(versionId);
		else diffShown.add(versionId);
	}

	async function startEdit(content: string, index: number) {
		editContent = editSeed = content;
		editingIndex = index;
		composerOpen = false;
		await tick();
		const textarea = document.querySelector<HTMLTextAreaElement>('textarea[name="content"]');
		if (textarea) {
			const rect = textarea.getBoundingClientRect();
			if (rect.top < 0 || rect.bottom > window.innerHeight) {
				textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
			}
		}
	}

	function cancelEdit() {
		if (editChanged) confirmDiscard = true;
		else closeEditors();
	}

	/**
	 * Whether saving takes the place of what came after. Not when that was sent, or
	 * when it is only an AI's suggestion: then it is added.
	 */
	function isEditingPreviousVersion(): boolean {
		if (editingIndex === null || sentFrom(editingIndex + 1)) return false;
		for (let i = editingIndex + 1; i < conversation.length; i++) {
			const entry = conversation[i];
			if (unread(entry)) continue;
			if (entry.content || entry.aiFeedback || entry.userRequest) return true;
		}
		return false;
	}

	/**
	 * The number the edit in progress will be saved as. An inline edit never
	 * overwrites the version it started from: it is appended as the next one, and
	 * editing an earlier version trims what came after it, so it follows the one on
	 * screen, or the last one where nothing is trimmed.
	 */
	let nextVersionNum = $derived.by(() => {
		if (editingIndex === null) return 0;
		const after = isEditingPreviousVersion() ? editingIndex : lastContentIndex;
		return (entryVersionNums[after] ?? 0) + 1;
	});

	// A save that changes nothing records no version (recordVersionIfChanged skips
	// it), so the labels must not promise one.
	let editChanged = $derived(
		editingIndex !== null &&
			editContent.trim() !== (conversation[editingIndex]?.content ?? '').trim()
	);

	function saveEdit() {
		if (isEditingPreviousVersion()) {
			const entry = conversation[editingIndex!];
			pendingOverwrite = { content: editContent, versionId: entry.versionId };
			showOverwriteConfirm = true;
		} else {
			const content = editContent;
			run('followup', async () => {
				await saveVersion(content);
				editingIndex = null;
			});
		}
	}

	/**
	 * Commit the edit and ask for a review in one step, like the own-version
	 * editor's. It appends instead of trimming, so this is only offered when the
	 * edit is not rewinding to an earlier version.
	 */
	function saveEditAndReview() {
		void saveAndReview(editContent, () => (editingIndex = null));
	}

	function confirmOverwrite() {
		showOverwriteConfirm = false;
		const pending = pendingOverwrite;
		pendingOverwrite = null;
		if (!pending) return;
		run('followup', async () => {
			await saveVersion(pending.content, { deleteAfterVersionId: pending.versionId });
			editingIndex = null;
		});
	}

	/**
	 * Run a delete and reset the view state that a shorter trail invalidates:
	 * the inline editors are keyed by entry index, so after a rewind they would
	 * point at whatever moved into that slot.
	 */
	function runDelete(versionId: number, scope: DeleteScope) {
		run('followup', async () => {
			await onDelete!(versionId, scope);
			editingIndex = null;
			editingFeedbackIndex = null;
			userExpanded = false;
		});
	}

	/** How many versions a delete from this entry takes with it. */
	function versionsRemovedFrom(entryIndex: number): number {
		let n = 0;
		for (let i = entryIndex; i < conversation.length; i++) {
			if (conversation[i].content) n++;
		}
		return n;
	}

	/**
	 * Ask first when the delete costs something that cannot be regenerated in a
	 * click — a version, or the turns recorded after this one. Clearing a
	 * trailing reply costs neither, so that stays a single click.
	 */
	function requestDelete(entryIndex: number, scope: DeleteScope) {
		const entry = conversation[entryIndex];
		const laterTurns = conversation.length - 1 - entryIndex;
		const versions = versionsRemovedFrom(entryIndex);
		if (laterTurns === 0 && versions === 0) {
			runDelete(entry.versionId, scope);
			return;
		}
		pendingDelete = {
			versionId: entry.versionId,
			scope,
			laterTurns,
			versions,
			keepsMessage: scope === 'response' && !!entry.userRequest
		};
	}

	function plural(n: number, one: string, many: string): string {
		return `${n} ${n === 1 ? one : many}`;
	}

	let deleteConfirmMessage = $derived.by(() => {
		const p = pendingDelete;
		if (!p) return '';
		const going: string[] = [];
		if (p.versions > 0) going.push(plural(p.versions, 'version', 'versions'));
		if (p.laterTurns > 0) going.push(plural(p.laterTurns, 'later turn', 'later turns'));
		const lines = [
			going.length
				? `This removes ${going.join(' and ')} from the conversation.`
				: 'This removes the turn from the conversation.'
		];
		if (p.laterTurns > 0) lines.push('The thread continues from here.');
		if (p.keepsMessage) lines.push('Your message stays, so you can edit it and send it again.');
		lines.push('This cannot be undone.');
		return lines.join(' ');
	});

	/**
	 * With the time, since versions are often minutes apart, in the timezone and
	 * clock the applicant chose. Both come from the `(app)` layout.
	 */
	function formatEntryDate(date: Date | string): string {
		const { timeFormat, userTimezone } = page.data as {
			timeFormat: TimeFormat;
			userTimezone: string | null;
		};
		return formatDateTimeCompact(date, timeFormat, { timezone: userTimezone });
	}

	/**
	 * A first version is a draft, whatever path wrote it. A message sent after
	 * advice goes down the revision path, so what it writes first is stored as
	 * `ai_revision`, and a connected app's writes are all `agent_revision`. With
	 * nothing before either there was nothing to revise, so both are labelled as
	 * the drafts they are.
	 */
	function entryLabel(entry: ConversationEntry, versionNum: number): string {
		if (versionNum === 1 && entry.type === 'ai_revision') return labels.ai_generation;
		if (versionNum === 1 && entry.type === 'agent_revision') return labels.agent_draft;
		return labels[entry.type] ?? 'Version';
	}

	function isUserEntry(entry: ConversationEntry): boolean {
		return entry.type === 'manual_edit';
	}
</script>

{#if generating}
	<div class="mb-3">
		<GenerationStatus active={generating} />
	</div>
{/if}

{#if aiError}
	<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
		<p class="text-sm text-[var(--dash-error)]">{aiError}</p>
	</div>
{/if}

<!-- Delete is a rewind: the thread is linear, so removing an entry removes what
     was written after it too. Which is why it sits on every entry rather than
     only the last one — "delete from here and carry on" is the move, and before
     this it was reachable only by deleting the tail one turn at a time, and not
     at all for a turn that never produced a version (advice, a review with no
     revision, or a message whose response was already cleared).

     The buttons under a version say one word, so they fit a phone on one line.
     What each does in full is its tooltip and its accessible name. -->
{#snippet deleteActions(entry: ConversationEntry, entryIndex: number)}
	{#if onDelete}
		{@const hasMessage = !!entry.userRequest}
		{@const hasReply = !!entry.aiFeedback || !!entry.content}
		{@const takesSent = sentFrom(entryIndex)}
		<!-- Kept messages are for sending again, which only the own AI steps do. -->
		{#if ownAi && hasMessage && hasReply}
			<button
				type="button"
				onclick={() => requestDelete(entryIndex, 'response')}
				disabled={busy || takesSent}
				title={takesSent
					? SENT_STAYS
					: 'Delete what the AI produced here and keep your message, so you can edit it and send it again'}
				class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" />
				Delete response
			</button>
		{/if}
		<button
			type="button"
			onclick={() => requestDelete(entryIndex, 'turn')}
			disabled={busy || takesSent}
			aria-label={hasMessage && hasReply
				? 'Delete turn'
				: entry.content
					? 'Delete version'
					: 'Delete'}
			title={takesSent
				? SENT_STAYS
				: entryIndex === conversation.length - 1
					? 'Delete this turn'
					: 'Delete this turn and everything after it'}
			class="flex items-center gap-1 rounded border border-red-500/30 px-2 py-1 text-xs text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" />
			Delete
		</button>
	{/if}
{/snippet}

{#snippet markButton(entry: ConversationEntry, mark: VersionMark, label: string, title: string)}
	{@const sets = mark === 'final' || mark === 'sent' || mark === 'accepted'}
	<button
		type="button"
		onclick={() => markVersion(entry, mark)}
		disabled={busy}
		aria-label={mark === 'accepted' ? `Use as ${applyNoun}` : undefined}
		{title}
		class="flex items-center gap-1 rounded border px-2 py-1 text-xs whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-sm:py-1.5 {sets
			? 'border-[var(--dash-success)]/40 text-[var(--dash-success)] hover:bg-[var(--dash-success-light)]'
			: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}"
	>
		{#if sets}
			<FontAwesomeIcon icon={mark === 'sent' ? faPaperPlane : faCheck} class="h-2.5 w-2.5" />
		{/if}
		{label}
	</button>
{/snippet}

{#snippet conversationEntry(entry: ConversationEntry, versionNum: number, entryIndex: number)}
	{@const userEntry = isUserEntry(entry)}
	{@const borderColor = userEntry ? 'border-blue-500/20' : 'border-purple-500/20'}
	{@const bgColor = userEntry ? 'bg-blue-500/10' : 'bg-purple-500/10'}
	{@const versionBgColor = userEntry ? 'bg-blue-500/15' : 'bg-purple-500/15'}
	{@const iconBg = userEntry ? 'bg-blue-500/15' : 'bg-purple-500/15'}
	{@const iconColor = userEntry ? 'text-blue-600' : 'text-purple-600'}
	<div class="space-y-3">
		{#if entry.userRequest}
			<div class="ml-6 rounded-lg border border-blue-500/20 bg-blue-500/10 p-2">
				<div class="mb-0.5 flex items-center justify-between">
					<div class="flex items-center gap-1.5">
						<div
							class="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-blue-500/15"
						>
							<FontAwesomeIcon icon={faPencil} class="h-2 w-2 text-blue-600" />
						</div>
						<p class="text-xs text-[var(--dash-text-muted)]">Your feedback</p>
					</div>
					{#if ownAi && editingFeedbackIndex !== entryIndex && !busy}
						<div class="flex items-center gap-2">
							{#if onDelete && !entry.content && !entry.aiFeedback}
								<button
									type="button"
									onclick={() =>
										run('followup', () =>
											onSendFollowup(entry.userRequest!, {
												updateContent: true,
												replaceVersionId: entry.versionId
											})
										)}
									class="flex items-center gap-1 text-xs text-[var(--dash-primary)] transition-colors hover:text-[var(--dash-primary-hover)]"
								>
									<FontAwesomeIcon icon={faRotateRight} class="h-2 w-2" />
									Regenerate
								</button>
							{/if}
							<button
								type="button"
								onclick={() => {
									editingFeedbackIndex = entryIndex;
									editingFeedbackText = entry.userRequest!;
								}}
								class="flex items-center gap-1 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
							>
								<FontAwesomeIcon icon={faPencil} class="h-2 w-2" />
								Edit
							</button>
						</div>
					{/if}
				</div>
				{#if editingFeedbackIndex === entryIndex}
					<AutoGrowTextarea
						bind:value={editingFeedbackText}
						minRows={3}
						maxRows={12}
						disabled={busy}
						class="mt-1 w-full rounded-md border border-[var(--dash-border)] px-2 py-1.5 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
					/>
					<div class="mt-1.5 flex items-center gap-1.5">
						<button
							type="button"
							onclick={() =>
								run('followup', async () => {
									await onSendFollowup(editingFeedbackText, {
										updateContent: true,
										replaceVersionId: entry.versionId
									});
									feedbackText = '';
									editingFeedbackIndex = null;
								})}
							disabled={busy || !editingFeedbackText.trim()}
							class="flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if busy && busyMode === 'followup'}
								<Spinner size="w-2.5 h-2.5" />
								Resending...
							{:else}
								Resend
							{/if}
						</button>
						<button
							type="button"
							onclick={() => {
								editingFeedbackIndex = null;
							}}
							disabled={busy}
							class="rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
						>
							Cancel
						</button>
					</div>
				{:else}
					<p class="text-sm whitespace-pre-wrap text-[var(--dash-text)]">{entry.userRequest}</p>
				{/if}
			</div>
		{/if}
		<!-- AI feedback bubble (separate from version) -->
		{#if !userEntry && entry.aiFeedback}
			<div class="rounded-lg border {borderColor} {bgColor} p-3">
				<div class="mb-1 flex items-center gap-2">
					<div class="h-5 w-5 rounded-full {iconBg} flex flex-shrink-0 items-center justify-center">
						<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5 {iconColor}" />
					</div>
					<p class="text-xs text-[var(--dash-text-muted)]">
						{entryLabel(entry, versionNum)}
						{#if entry.date}
							<span class="ml-1">&middot; {formatEntryDate(entry.date)}</span>
						{/if}
					</p>
				</div>
				<div class="ai-feedback mb-1 text-sm text-[var(--dash-text)]">
					<!-- LLM output. renderSafeMarkdown escapes raw HTML tokens to inert text and -->
					<!-- allowlists http/https/mailto on links, so nothing here renders as markup. -->
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html renderSafeMarkdown(entry.aiFeedback)}
				</div>
				<!-- Advice, or a review that only commented, is a suggestion nothing has
				     acted on yet, so the turn offers to write it. Last turn only: the
				     request continues the thread from its end, so anywhere else "your
				     suggestions above" would mean the wrong turn. The request is the
				     editor's wording, not the applicant's, so it goes as the
				     `apply_advice` step, which is not recorded as their message. -->
				{#if ownAi && !entry.content && !isEditing && hasThread && entryIndex === conversation.length - 1}
					<button
						type="button"
						onclick={() =>
							run('apply', () =>
								onSendFollowup(`Now write the ${applyNoun}, applying your suggestions above.`, {
									updateContent: true,
									mode: 'apply_advice'
								})
							)}
						disabled={busy}
						class="mt-2 flex items-center gap-1 rounded border border-[var(--dash-primary)] px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'apply'}
							<Spinner size="w-2.5 h-2.5" />
							Writing…
						{:else}
							<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5" />
							Write a version from this {entry.type === 'ai_advice' ? 'advice' : 'feedback'}
						{/if}
					</button>
				{/if}
			</div>
		{/if}
		<!-- Version box -->
		{#if entry.content}
			{@const isEditingThis = editingIndex === entryIndex}
			{@const editingPrevious = isEditingPreviousVersion()}
			{@const hasPrevious = getPreviousContent(entryIndex) !== null}
			{@const inUse =
				!!onApplyVersion && !!entry.content && sameText(entry.content, currentContent)}
			{@const isLive = !!live && entry.versionId === live.id}
			{@const showingDiff = !isEditingThis && hasPrevious && diffShown.has(entry.versionId)}
			<div
				class="{userEntry ? 'ml-6' : ''} rounded-lg border {inUse ||
				(isLive && (entry.final || entry.sentOn))
					? 'border-[var(--dash-success)]'
					: borderColor} {versionBgColor}"
			>
				<div
					class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs font-semibold tracking-wide text-[var(--dash-text-secondary)] uppercase"
				>
					{#if userEntry}
						<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5 {iconColor}" />
					{:else}
						<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5 {iconColor}" />
					{/if}
					Version {versionNum}{#if !userEntry}
						<span class="font-normal normal-case">
							({versionNum === 1 ? 'AI assisted' : 'AI revised'})
						</span>{/if}
					{#if entry.date}
						<span class="font-normal text-[var(--dash-text-muted)] normal-case">
							&middot; {formatEntryDate(entry.date)}
						</span>
					{/if}
					{#if isEditingThis}
						<span
							class="ml-auto flex items-center gap-1 rounded-full bg-[var(--dash-primary-light)] px-2 py-0.5 font-medium text-[var(--dash-primary)] normal-case"
						>
							<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
							{#if !editChanged}
								Editing
							{:else if editingPrevious}
								Saves as version {nextVersionNum}, replacing later ones
							{:else}
								Saves as version {nextVersionNum}
							{/if}
						</span>
					{:else if entry.sentOn && onMarkVersion}
						<span
							class="ml-auto flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-700 normal-case dark:bg-blue-900/30 dark:text-blue-400"
						>
							<FontAwesomeIcon icon={faPaperPlane} class="h-2.5 w-2.5" />
							Sent {formatDate(entry.sentOn, { timezone: 'UTC' })}
						</span>
					{:else if inUse || (entry.final && onMarkVersion)}
						<span
							class="ml-auto flex items-center gap-1 rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 font-medium text-[var(--dash-success)] normal-case"
						>
							<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
							{inUse ? 'In use' : 'Final'}
						</span>
					{:else if waiting.includes(entry.versionId)}
						<span
							class="ml-auto rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 normal-case dark:bg-amber-900/30 dark:text-amber-400"
						>
							Waiting for you
						</span>
					{/if}
				</div>
				<div class="px-3 pb-3">
					{#if !isEditingThis && hasPrevious && !isEditing}
						<div class="mb-1 flex justify-end gap-1.5">
							<button
								type="button"
								onclick={() => toggleDiff(entry.versionId)}
								class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
							>
								<FontAwesomeIcon icon={showingDiff ? faEyeSlash : faEye} class="h-2.5 w-2.5" />
								{showingDiff ? 'Hide changes' : 'Show changes'}
							</button>
						</div>
					{/if}
					{#if isEditingThis}
						{#key editorMount}
							<SimpleEditor
								content={editSeed}
								markdown={true}
								onUpdate={(md) => {
									if (editingIndex !== entryIndex) return;
									editContent = md;
									keepEdit();
								}}
							/>
						{/key}
						{#if draft}<DraftStatus {draft} />{/if}
					{:else if showingDiff}
						{@const prevContent = getPreviousContent(entryIndex) || ''}
						{@const diff = markdownDiff(prevContent, entry.content || '')}
						{#if !diff.marked}
							<p class="mb-2 text-xs text-[var(--dash-text-muted)] italic">
								No words changed, only line breaks or spacing.
							</p>
						{/if}
						<!-- `tiptap` for the editor's own text styles (SimpleEditor), so the -->
						<!-- changes read like the version they are of. -->
						<div data-diff class="tiptap prose prose-sm max-w-none text-[var(--dash-text)]">
							<!-- renderSafeMarkdown's output (raw HTML escaped, link schemes allowlisted) -->
							<!-- with only fixed-class <span>s added around text runs: see markdown-diff.ts. -->
							<!-- eslint-disable-next-line svelte/no-at-html-tags -->
							{@html diff.html}
						</div>
					{:else}
						<SimpleEditor content={entry.content || ''} editable={false} markdown={true} />
					{/if}
					{#if isEditingThis}
						<div class="mt-2 flex flex-wrap items-center gap-1.5">
							{#if editingPrevious}
								<button
									type="button"
									disabled={busy || !editContent.trim()}
									onclick={saveEdit}
									class="flex items-center gap-1 rounded bg-amber-500/80 px-2 py-1 text-xs text-white transition-colors hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
								>
									Save & continue here
								</button>
							{:else}
								<button
									type="button"
									disabled={busy || !editContent.trim()}
									onclick={saveEdit}
									class="flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{editChanged ? `Save as version ${nextVersionNum}` : 'Save'}
								</button>
								<button
									type="button"
									disabled={busy || !editContent.trim()}
									onclick={saveEditAndReview}
									class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{#if busy && busyMode === 'review'}
										<Spinner size="w-2.5 h-2.5" />
										Reviewing…
									{:else}
										<FontAwesomeIcon icon={ownAi ? faRobot : faComments} class="h-2.5 w-2.5" />
										{saveAndReviewLabel}
									{/if}
								</button>
							{/if}
							<button
								type="button"
								onclick={cancelEdit}
								disabled={busy}
								class="rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
							>
								{editChanged ? 'Discard' : 'Cancel'}
							</button>
						</div>
					{:else if !isEditing}
						{#if hasPrevious}
							<div class="mt-2 flex justify-end">
								<button
									type="button"
									onclick={() => toggleDiff(entry.versionId)}
									class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
								>
									<FontAwesomeIcon icon={showingDiff ? faEyeSlash : faEye} class="h-2.5 w-2.5" />
									{showingDiff ? 'Hide changes' : 'Show changes'}
								</button>
							</div>
						{/if}
						<!-- Wraps where the row is too narrow, with each label kept on one
						     line. On a phone the buttons are taller and further apart. -->
						<div
							class="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--dash-border)]/50 pt-2 max-sm:gap-2 [&>button]:whitespace-nowrap max-sm:[&>button]:py-1.5"
						>
							{#if ownVersionEditor}
								<button
									type="button"
									onclick={() => startEdit(entry.content ?? '', entryIndex)}
									disabled={busy || composerFilled}
									title={composerFilled
										? 'Save or discard your own version below first'
										: 'Edit this version'}
									class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
								>
									<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
									Edit
								</button>
							{/if}
							<!-- Reviewing means reviewing the *latest version*, which is not the
							     same as the last entry: ask a question after a draft and the
							     advice turn lands below it. Keyed to conversation.length - 1,
							     the button then vanished until the next version was written.
							     A version that is waiting is not the one a review reads. -->
							{#if entryIndex === workingIndex}
								{#if ownAi}
									<button
										type="button"
										onclick={() => run('review', () => onReview(entry.content!))}
										disabled={busy}
										class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
									>
										{#if busy && busyMode === 'review'}
											<Spinner size="w-2.5 h-2.5" />
										{:else}
											<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5" />
										{/if}
										AI review
									</button>
								{:else}
									<button
										type="button"
										onclick={() => askAssistant('review')}
										disabled={busy}
										aria-label="Review with assistant"
										title="Ask your assistant to review this version"
										class="flex items-center gap-1 rounded border border-[var(--dash-primary)]/50 px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
									>
										<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
										Review
									</button>
								{/if}
							{/if}
							{@render deleteActions(entry, entryIndex)}
							{#if onMarkVersion}
								<div class="ml-auto flex flex-wrap items-center gap-1.5 max-sm:gap-2">
									{#if entry.sentOn}
										{@render markButton(entry, 'unsent', 'Not sent', 'It was not sent after all')}
									{:else if entry.final}
										{@render markButton(
											entry,
											'draft',
											'Not final',
											entry.waiting
												? 'Take this version back to waiting for you'
												: 'Make this version a draft again'
										)}
										{#if sentByHand}
											{@render markButton(
												entry,
												'sent',
												'Mark as sent',
												`Keep this version as the ${applyNoun} you sent`
											)}
										{/if}
									{/if}
									{#if waiting.includes(entry.versionId)}
										{@render markButton(
											entry,
											'accepted',
											'Use',
											`Use this version as your ${applyNoun}, as a draft`
										)}
									{/if}
									{#if !entry.final && !(entry.sentOn && isLive)}
										{@render markButton(
											entry,
											'final',
											'Mark as final',
											`This version is your ${applyNoun}`
										)}
									{/if}
								</div>
							{:else if onApplyVersion && !inUse}
								<button
									type="button"
									onclick={() => run('followup', () => onApplyVersion(entry.content!))}
									disabled={busy}
									aria-label="Use as {applyNoun}"
									title="Use this version as your {applyNoun}"
									class="ml-auto flex items-center gap-1 rounded border border-[var(--dash-success)]/40 px-2 py-1 text-xs text-[var(--dash-success)] transition-colors hover:bg-[var(--dash-success-light)] disabled:cursor-not-allowed disabled:opacity-50"
								>
									<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
									Use
								</button>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		{/if}
		<!-- What this turn was built from: the applicant's own projects, stories and
		     past application writing that retrieval put in front of the model. Under
		     the turn rather than beside it, because it is an attribute of that
		     answer — a later turn retrieves against a different query and gets a
		     different set. Renders nothing for a manual edit, which retrieved
		     nothing to report. -->
		{#if !userEntry}
			<RetrievalSources
				sources={entry.sources}
				empty={!!entry.sourcesEmpty}
				crowdedOut={!!entry.sourcesCrowdedOut}
				retrieval={entry.retrieval ?? null}
			/>
		{/if}
		<!-- Turns that produced no version — advice, a review that only commented,
		     or a message whose response was cleared — have no version box to hang
		     actions off, so they get their own row. -->
		{#if !entry.content && !isEditing && onDelete}
			<div class="flex items-center gap-1.5 {entry.aiFeedback ? '' : 'ml-6'}">
				{@render deleteActions(entry, entryIndex)}
			</div>
		{/if}
	</div>
{/snippet}

{#if newerDraft}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Version {newerDraft.text} is {newerDraft.mark}, so that is your {applyNoun} now. Version {newerDraft.draft}
		is a newer draft.
	</p>
{:else if waiting.length && live}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		{writer} wrote version {entryVersionNums[indexOf({ id: Math.max(...waiting) })]}. Your {applyNoun}
		is still version {entryVersionNums[indexOf(live)]} until you use it.
	</p>
{/if}

{#if notMarkedSent}
	{@const entry = notMarkedSent}
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
		<p class="text-[var(--dash-text-secondary)]">
			Your application is sent, but this {applyNoun} is not marked as sent, because an AI wrote it and
			you have not used it yet. Did it go out like this?
		</p>
		{@render markButton(
			entry,
			'sent',
			'Mark as sent',
			`Keep version ${entryVersionNums[indexOf(live)]} as the ${applyNoun} you sent`
		)}
	</div>
{/if}

<!-- Timeline -->
{#if conversation.length > 0}
	{#if canCollapse}
		<div class="flex justify-center">
			<button
				type="button"
				onclick={() => (userExpanded = !userExpanded)}
				class="inline-flex items-center gap-1.5 px-3 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				<FontAwesomeIcon icon={collapsed ? faChevronDown : faChevronUp} class="h-2.5 w-2.5" />
				{collapsed
					? `Show full conversation · ${hiddenTurns} earlier ${hiddenTurns === 1 ? 'turn' : 'turns'}`
					: 'Collapse · show only the latest'}
			</button>
		</div>
	{/if}
	<div class="space-y-3">
		{#each conversation as entry, i (i)}
			{#if !collapsed || i >= firstShown || alwaysShown(entry)}
				{#if i === conversation.length - 1}
					<div bind:this={lastEntryEl} class="scroll-mt-16">
						{@render conversationEntry(entry, entryVersionNums[i], i)}
					</div>
				{:else}
					{@render conversationEntry(entry, entryVersionNums[i], i)}
				{/if}
			{/if}
		{/each}
	</div>
{/if}

<!-- Composer: the one place to either brief/message the AI or write your own
     version. Where the assistant does the AI's part, messages go in its chat, and
     what is left here is your own version and the way to that chat.
     Deliberately the same shape before the thread starts and after it — before, the box briefs the first AI turn (and may be left blank);
     after, it's a message to the AI. Which AI step runs is chosen by the
     button pressed, never by which part of the page you're in. The "my own
     version" editor stays separate so a message to the AI is never saved as
     content. -->
{#snippet composer()}
	<div class="space-y-2">
		{#if ownAi}
			<AutoGrowTextarea
				bind:value={feedbackText}
				placeholder={hasThread
					? 'Message the AI — e.g. “make it more concise”, or “write it based on your advice”…'
					: autoMode
						? 'Ask for a draft or ask a question — e.g. “write it, keep it under 150 words”, or “what should I emphasize?” Leave blank for a first draft.'
						: 'Optional — tell the AI what to focus on, e.g. “keep it under 100 words”. Leave blank to let it work from your profile and the job.'}
				minRows={3}
				maxRows={12}
				disabled={busy}
				class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
			/>
			{#if autoMode && !hasThread}
				<!-- Starter chips: the old advice/generate kept as one-tap, discoverable
	         shortcuts over the single Send (which lets the model decide). -->
				<div class="flex flex-wrap items-center gap-1.5">
					<span class="text-xs text-[var(--dash-text-muted)]">Try:</span>
					<button
						type="button"
						onclick={() =>
							run('generate', async () => {
								await onGenerate('generate', feedbackText.trim() || undefined);
								feedbackText = '';
							})}
						disabled={busy}
						class="flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'generate'}
							<Spinner size="w-2.5 h-2.5" />
							Writing…
						{:else}
							<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
							Write a draft
						{/if}
					</button>
					<button
						type="button"
						onclick={() =>
							run('advice', async () => {
								await onGenerate('advice', feedbackText.trim() || undefined);
								feedbackText = '';
							})}
						disabled={busy}
						class="flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'advice'}
							<Spinner size="w-2.5 h-2.5" />
							Thinking…
						{:else}
							<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
							Get advice
						{/if}
					</button>
				</div>
			{/if}
		{/if}
		<div class="flex flex-wrap items-center justify-between gap-2">
			<!-- Writing it yourself is a peer of the AI steps, not a fallback. With no
         thread yet there's nothing else on the page competing for attention,
         so it gets a full button rather than the inline link it is mid-thread.
         Hidden when the host owns the manual surface (ownVersionEditor=false). -->
			{#if ownVersionEditor && !isEditing}
				<button
					type="button"
					onclick={() => (composerOpen = !composerOpen)}
					title="Write or paste your own version"
					class={hasThread
						? 'flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]'
						: 'flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}
				>
					<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
					Write my own
				</button>
			{:else}
				<span></span>
			{/if}
			{#if !ownAi}
				{#if onOpenAssistant && !assistantStarts}
					<button
						type="button"
						onclick={() => toAssistant(onOpenAssistant)}
						disabled={busy}
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Ask for changes
					</button>
				{/if}
			{:else if hasThread}
				<button
					type="button"
					onclick={() =>
						run('followup', async () => {
							await onSendFollowup(feedbackText, { updateContent: true });
							feedbackText = '';
						})}
					disabled={busy || !feedbackText.trim()}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if busy && busyMode === 'followup'}
						<Spinner size="w-3 h-3" />
						Sending…
					{:else}
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Send to AI
					{/if}
				</button>
			{:else if autoMode}
				<button
					type="button"
					onclick={() =>
						run('auto', async () => {
							await onGenerate('auto', feedbackText.trim() || undefined);
							feedbackText = '';
						})}
					disabled={busy}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if busy && busyMode === 'auto'}
						<Spinner size="w-3 h-3" />
						Sending…
					{:else}
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Send to AI
					{/if}
				</button>
			{:else}
				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={() =>
							run('advice', async () => {
								await onGenerate('advice', feedbackText.trim() || undefined);
								feedbackText = '';
							})}
						disabled={busy}
						class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)] px-3 py-1.5 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'advice'}
							<Spinner size="w-3 h-3" />
							Generating…
						{:else}
							<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
							AI advice
						{/if}
					</button>
					<button
						type="button"
						onclick={() =>
							run('generate', async () => {
								await onGenerate('generate', feedbackText.trim() || undefined);
								feedbackText = '';
							})}
						disabled={busy}
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'generate'}
							<Spinner size="w-3 h-3" />
							Generating…
						{:else}
							<FontAwesomeIcon icon={faRobot} class="h-3 w-3" />
							AI generate
						{/if}
					</button>
				</div>
			{/if}
		</div>

		{#if composerOpen}
			<div class="space-y-2 rounded-lg border border-[var(--dash-border)] p-3">
				<p class="text-xs font-medium text-[var(--dash-text-secondary)]">Your own version</p>
				{#key editorMount}
					<SimpleEditor
						bind:content={composerContent}
						markdown={true}
						{placeholder}
						onUpdate={keepComposer}
					/>
				{/key}
				{#if draft}<DraftStatus {draft} />{/if}
				<div class="flex flex-wrap items-center justify-end gap-2">
					<button
						type="button"
						onclick={() => {
							if (composerFilled) confirmDiscard = true;
							else closeEditors();
						}}
						disabled={busy}
						class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{composerFilled ? 'Discard' : 'Cancel'}
					</button>
					<button
						type="button"
						onclick={() =>
							saveAndReview(composerContent, () => {
								composerContent = '';
								composerOpen = false;
							})}
						disabled={busy || !composerContent.trim()}
						class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if busy && busyMode === 'review'}
							<Spinner size="w-3 h-3" />
							Reviewing…
						{:else}
							<FontAwesomeIcon icon={ownAi ? faRobot : faComments} class="h-3 w-3" />
							{saveAndReviewLabel}
						{/if}
					</button>
					<button
						type="button"
						onclick={() =>
							run('followup', async () => {
								await saveVersion(composerContent);
								composerContent = '';
								composerOpen = false;
							})}
						disabled={busy || !composerContent.trim()}
						class="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/20 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
						Save my version
					</button>
				</div>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet assistantStart()}
	<div role="group" aria-label="With your assistant" class="flex flex-wrap items-center gap-2">
		<p class="mr-auto text-sm text-[var(--dash-text)]">
			With your assistant
			<span class="block text-xs text-[var(--dash-text-muted)]">
				It opens beside this page, and what it writes appears here.
			</span>
		</p>
		<button
			type="button"
			onclick={() => askAssistant('draft')}
			disabled={busy}
			class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
			Write a draft
		</button>
		<button
			type="button"
			onclick={() => askAssistant('advice')}
			disabled={busy}
			class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)] px-3 py-1.5 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
			Get advice
		</button>
		{#if onOpenAssistant}
			<button
				type="button"
				onclick={() => toAssistant(onOpenAssistant)}
				disabled={busy}
				class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				Say what you want
			</button>
		{/if}
	</div>
{/snippet}

<!-- Before the first turn the composer IS the page, so it gets a card to sit
     in; once the timeline is above it, it reads as the thread's input line. -->
{#if conversation.length === 0}
	<Card padding="md">
		<div class="space-y-4">
			{#if assistantStarts}{@render assistantStart()}{/if}
			{@render composer()}
		</div>
	</Card>
{:else}
	{#if assistantStarts}<Card padding="md">{@render assistantStart()}</Card>{/if}
	{@render composer()}
{/if}

<!-- Delete Confirmation Modal — only raised for a delete that costs a version
     or later turns; see requestDelete. -->
<ConfirmModal
	isOpen={pendingDelete !== null}
	title={pendingDelete?.scope === 'response' ? 'Delete response' : 'Delete turn'}
	message={deleteConfirmMessage}
	confirmLabel="Delete"
	onCancel={() => (pendingDelete = null)}
	onConfirm={() => {
		const pending = pendingDelete;
		pendingDelete = null;
		if (pending) runDelete(pending.versionId, pending.scope);
	}}
/>

<ConfirmModal
	isOpen={confirmDiscard}
	title="Discard your edits?"
	message="What you typed since the last saved version is thrown away. This cannot be undone."
	confirmLabel="Discard"
	onCancel={() => (confirmDiscard = false)}
	onConfirm={discardDraft}
/>

<!-- Overwrite Previous Version Confirmation Modal -->
<ConfirmModal
	isOpen={showOverwriteConfirm}
	title="Save Previous Version"
	message="Saving this version will remove all feedback and versions that came after it. This cannot be undone."
	confirmLabel="Save & continue here"
	onCancel={() => {
		showOverwriteConfirm = false;
		pendingOverwrite = null;
	}}
	onConfirm={confirmOverwrite}
/>

<style>
	:global(.ai-feedback p) {
		margin-bottom: 0.5rem;
	}
	:global(.ai-feedback p:last-child) {
		margin-bottom: 0;
	}
	:global(.ai-feedback ul),
	:global(.ai-feedback ol) {
		margin: 0.5rem 0;
		padding-left: 1.5rem;
	}
	:global(.ai-feedback ul) {
		list-style-type: disc;
	}
	:global(.ai-feedback ol) {
		list-style-type: decimal;
	}
	:global(.ai-feedback li) {
		margin-bottom: 0.25rem;
	}
	:global(.ai-feedback strong) {
		font-weight: 600;
	}
	:global(.ai-feedback h1),
	:global(.ai-feedback h2),
	:global(.ai-feedback h3) {
		font-weight: 600;
		margin: 0.75rem 0 0.25rem;
	}
</style>
