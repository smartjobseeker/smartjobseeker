/**
 * The two editors of a text: a version opened in its place in the timeline, and
 * the user's own version below it. What is typed is kept as a draft, and saving
 * it is a new version.
 *
 * Call it while the component sets up: it opens a stored draft again.
 */
import { tick, untrack } from 'svelte';
import { refreshAll } from '$app/navigation';
import { sameText } from '#lib/utils/same-text.ts';
import type { StoredDraft } from '#lib/texts/draft-types.ts';
import { textDraft } from '#lib/texts/text-draft.svelte.ts';
import type { TimelineHost } from './timeline-host';
import type { TimelineTurns } from './timeline-turns.svelte';
import type { TimelineVersions } from './timeline-versions.svelte';

export function timelineEditing(
	host: TimelineHost,
	versions: TimelineVersions,
	turns: TimelineTurns
) {
	// Inline edit state: which version index is being edited (null = none).
	let editingIndex = $state<number | null>(null);
	let editContent = $state('');
	// What the inline editor opens with. It reads its text only when it mounts,
	// so `editorMount` moves when a draft from elsewhere takes its place.
	let editSeed = $state('');
	let editorMount = $state(0);
	const isEditing = $derived(editingIndex !== null);
	// A restored edit can be of a version from before the latest one.
	const firstShown = $derived(
		editingIndex === null
			? versions.lastContentIndex
			: Math.min(versions.lastContentIndex, editingIndex)
	);

	// Bottom composer: "write / paste my own version" editor (kept distinct from
	// the chat input so a message to the AI is never mistaken for an answer).
	let composerOpen = $state(false);
	let composerContent = $state('');
	const composerFilled = $derived(composerContent.trim().length > 0);

	// Confirm dialog for saving a previous version (will remove later entries)
	let showOverwriteConfirm = $state(false);
	let pendingOverwrite = $state<{
		content: string;
		versionId: number;
		lastShownId?: number;
	} | null>(null);

	/*
	 * The edit in progress, kept on the server (text-draft.svelte.ts). Opened again
	 * here on the next visit, in the editor it was typed in. One whose version is
	 * gone opens as a text of the user's own, so it is never lost.
	 */
	const loadedDraft = untrack(() => host.draftSource);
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
			? host.conversation.findIndex((e) => !!e.content && e.versionId === stored.baseVersionId)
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
		const base = editingIndex === null ? null : host.conversation[editingIndex];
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
	async function saveVersion(
		content: string,
		opts: { deleteAfterVersionId?: number; lastShownId?: number } = {}
	) {
		await draft?.settle();
		await host.onSaveVersion(content, opts);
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
		void turns.run('followup', async () => {
			await draft?.discard();
			closeEditors();
		});
	}

	/** Save the user's own text, then have it reviewed, by whichever of the two reviews here. */
	async function saveAndReview(content: string, done: () => void) {
		if (versions.ownAi) {
			await turns.run('review', async () => {
				// Saved on its own first: a review that fails leaves a version, not a
				// draft of one.
				if (!sameText(content, host.conversation[versions.workingIndex]?.content))
					await saveVersion(content);
				done();
				await host.onReview();
			});
			return;
		}
		let saved = false;
		await turns.run('review', async () => {
			await saveVersion(content);
			done();
			saved = true;
		});
		if (saved) await turns.askAssistant('review');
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
	 * Whether saving can take the place of what came after. Not when that was sent,
	 * or when it is only an AI's suggestion: then it is always added.
	 */
	function isEditingPreviousVersion(): boolean {
		if (editingIndex === null || versions.sentFrom(editingIndex + 1)) return false;
		for (let i = editingIndex + 1; i < host.conversation.length; i++) {
			const entry = host.conversation[i];
			if (versions.unread(entry)) continue;
			if (entry.content || entry.aiFeedback || entry.userRequest) return true;
		}
		return false;
	}

	/**
	 * The number the edit in progress will be saved as. An inline edit never
	 * overwrites the version it started from: it is added after the last one.
	 */
	const nextVersionNum = $derived(
		editingIndex === null ? 0 : (versions.entryVersionNums[versions.lastContentIndex] ?? 0) + 1
	);

	// A save that changes nothing records no version (recordVersionIfChanged skips
	// it), so the labels must not promise one.
	const editChanged = $derived(
		editingIndex !== null &&
			editContent.trim() !== (host.conversation[editingIndex]?.content ?? '').trim()
	);

	/** Save the edit as the newest version. Nothing that came after its base goes. */
	function saveEdit() {
		const content = editContent;
		turns.run('followup', async () => {
			await saveVersion(content);
			editingIndex = null;
		});
	}

	/** Go on from an earlier version instead, without what came after it. Asks first. */
	function saveEditInPlace() {
		if (editingIndex === null) return;
		pendingOverwrite = {
			content: editContent,
			versionId: host.conversation[editingIndex].versionId,
			lastShownId: versions.lastShownId
		};
		showOverwriteConfirm = true;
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
		turns.run('followup', async () => {
			await saveVersion(pending.content, {
				deleteAfterVersionId: pending.versionId,
				lastShownId: pending.lastShownId
			});
			editingIndex = null;
		});
	}

	return {
		get editContent() {
			return editContent;
		},
		set editContent(value) {
			editContent = value;
		},
		get composerOpen() {
			return composerOpen;
		},
		set composerOpen(value) {
			composerOpen = value;
		},
		get composerContent() {
			return composerContent;
		},
		set composerContent(value) {
			composerContent = value;
		},
		get showOverwriteConfirm() {
			return showOverwriteConfirm;
		},
		set showOverwriteConfirm(value) {
			showOverwriteConfirm = value;
		},
		get pendingOverwrite() {
			return pendingOverwrite;
		},
		set pendingOverwrite(value) {
			pendingOverwrite = value;
		},
		get confirmDiscard() {
			return confirmDiscard;
		},
		set confirmDiscard(value) {
			confirmDiscard = value;
		},
		get editingIndex() {
			return editingIndex;
		},
		get editSeed() {
			return editSeed;
		},
		get editorMount() {
			return editorMount;
		},
		get isEditing() {
			return isEditing;
		},
		get firstShown() {
			return firstShown;
		},
		get composerFilled() {
			return composerFilled;
		},
		get nextVersionNum() {
			return nextVersionNum;
		},
		get editChanged() {
			return editChanged;
		},
		draft,
		keepEdit,
		keepComposer,
		saveVersion,
		closeEditors,
		/** Close the inline editor, whose entry may be another one after a delete. */
		stopEditing: () => (editingIndex = null),
		discardDraft,
		saveAndReview,
		startEdit,
		cancelEdit,
		isEditingPreviousVersion,
		saveEdit,
		saveEditInPlace,
		saveEditAndReview,
		confirmOverwrite
	};
}

export type TimelineEditing = ReturnType<typeof timelineEditing>;
