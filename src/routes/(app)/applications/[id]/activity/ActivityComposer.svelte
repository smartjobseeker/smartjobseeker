<script lang="ts">
	/*
	 * Adding an entry: a file, a note, or both. The host page must expose the
	 * `create` and `extract` actions.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faFileArrowUp,
		faPaperclip,
		faPenToSquare,
		faPlus,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { fileFacts, fileIcon } from './activity-stream';

	/*
	 * A file and a note are two equal ways in, not a note with an optional
	 * attachment. Most entries are a file alone (a transcript, a contract, a
	 * screenshot) that speaks for itself, so the composer opens on a choice
	 * between the two, and a staged file needs no text to be saved. A note can
	 * still be added to a file, and a file to a note.
	 */
	let composerText = $state('');
	let stagedFile = $state<File | null>(null);
	let noteOpen = $state(false);
	let saving = $state(false);
	let dragging = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let noteInput = $state<HTMLTextAreaElement | null>(null);
	let submitButton = $state<HTMLButtonElement | null>(null);

	const composerOpen = $derived(!!stagedFile || noteOpen);

	/**
	 * Route a File into the hidden input so the ordinary form submission carries
	 * it. A file arriving by paste or drop is not in any input, and assigning
	 * `.files` needs a DataTransfer — this is the only way to hand it to
	 * `use:enhance` without hand-rolling the whole request.
	 */
	function stageFile(file: File) {
		if (!fileInput) return;
		const dt = new DataTransfer();
		dt.items.add(file);
		fileInput.files = dt.files;
		stagedFile = file;
		// A file alone is a complete entry: Enter saves it.
		if (!noteOpen) setTimeout(() => submitButton?.focus());
	}

	function clearFile() {
		if (fileInput) fileInput.value = '';
		stagedFile = null;
	}

	function openNote(text = '') {
		noteOpen = true;
		if (text) composerText = composerText ? `${composerText}\n\n${text}` : text;
		setTimeout(() => noteInput?.focus());
	}

	function resetComposer() {
		composerText = '';
		noteOpen = false;
		clearFile();
	}

	/**
	 * Paste into the note: a file on the clipboard (a screenshot, a copied PDF)
	 * is staged rather than pasted as its name; text pastes normally.
	 */
	function onPaste(event: ClipboardEvent) {
		const file = event.clipboardData?.files?.[0];
		if (!file) return; // plain text: let the textarea handle it normally
		event.preventDefault();
		stageFile(file);
	}

	const isTypingTarget = (el: EventTarget | null) =>
		el instanceof HTMLElement &&
		(el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

	/**
	 * Ctrl+V anywhere on the page, with nothing else focused, still works the
	 * way it did when the composer was a bare textarea: a file is staged, and
	 * text (an email, a chat message) opens a note holding it.
	 */
	function onWindowPaste(event: ClipboardEvent) {
		if (event.defaultPrevented || isTypingTarget(event.target)) return;
		const file = event.clipboardData?.files?.[0];
		if (file) {
			event.preventDefault();
			stageFile(file);
			return;
		}
		const text = event.clipboardData?.getData('text/plain')?.trim();
		if (text) {
			event.preventDefault();
			openNote(text);
		}
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		const file = event.dataTransfer?.files?.[0];
		if (file) stageFile(file);
	}

	function handleCreate() {
		saving = true;
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (opts?: { reset?: boolean }) => Promise<void>;
		}) => {
			await update({ reset: false });
			saving = false;
			if (result.type !== 'success') return;

			resetComposer();

			// The entry is already written and on screen. Reading the file is a
			// second request so a large PDF never holds the composer open — see the
			// create action.
			// The stream already shows the entry with "Reading the file…", because
			// the row exists with extraction_status "pending" — no separate spinner
			// state is needed here.
			if (result.data?.needsExtraction && result.data?.createdId) {
				const body = new FormData();
				body.set('id', String(result.data.createdId));
				await fetch('?/extract', { method: 'POST', body });
				await refreshAll();
			}
		};
	}
</script>

<svelte:window onpaste={onWindowPaste} />

<!--
  The composer sits at the TOP because the stream is newest-first — what you
  just added should appear directly beneath it. There is no type picker, no
  stage picker, no date field and no title field: every one of those is
  derived and stays editable afterwards.

  It opens on two equal choices, a file or a note, because most entries are a
  file that needs no words of its own. Dropping or pasting a file anywhere on
  the page skips the choice.
-->
<form method="POST" action="?/create" enctype="multipart/form-data" use:enhance={handleCreate}>
	<div
		role="presentation"
		ondragover={(e) => {
			e.preventDefault();
			dragging = true;
		}}
		ondragleave={() => (dragging = false)}
		ondrop={onDrop}
		class="rounded-lg border transition-colors {dragging
			? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
			: 'border-[var(--dash-border)] bg-[var(--dash-card)]'}"
	>
		<!-- Carries a chosen, pasted or dropped File into the ordinary form submission. -->
		<input
			bind:this={fileInput}
			type="file"
			name="file"
			class="hidden"
			onchange={(e) => {
				const f = (e.currentTarget as HTMLInputElement).files?.[0];
				if (!f) return;
				stagedFile = f;
				if (!noteOpen) setTimeout(() => submitButton?.focus());
			}}
		/>

		{#if !composerOpen}
			<div class="grid gap-2 p-2 sm:grid-cols-2">
				<button
					type="button"
					onclick={() => fileInput?.click()}
					class="flex items-center gap-3 rounded-md border border-dashed px-3 py-3 text-left transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-primary)]/5 {dragging
						? 'border-[var(--dash-primary)]'
						: 'border-[var(--dash-border)]'}"
				>
					<FontAwesomeIcon
						icon={faFileArrowUp}
						class="h-5 w-5 shrink-0 text-[var(--dash-primary)]"
					/>
					<span class="min-w-0">
						<span class="block text-sm font-medium text-[var(--dash-text)]">
							{dragging ? 'Drop to add it' : 'Add a file'}
						</span>
						<span class="block text-xs text-[var(--dash-text-muted)]">
							A transcript, contract, email or screenshot. Drop or paste it here.
						</span>
					</span>
				</button>
				<button
					type="button"
					onclick={() => openNote()}
					class="flex items-center gap-3 rounded-md border border-dashed border-[var(--dash-border)] px-3 py-3 text-left transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-primary)]/5"
				>
					<FontAwesomeIcon
						icon={faPenToSquare}
						class="h-5 w-5 shrink-0 text-[var(--dash-primary)]"
					/>
					<span class="min-w-0">
						<span class="block text-sm font-medium text-[var(--dash-text)]">Write a note</span>
						<span class="block text-xs text-[var(--dash-text-muted)]">
							An update in your own words, or a pasted message.
						</span>
					</span>
				</button>
			</div>
		{:else}
			{#if stagedFile}
				<div class="flex items-center gap-3 px-3 pt-3">
					<FontAwesomeIcon
						icon={fileIcon(stagedFile.type, stagedFile.name)}
						class="h-6 w-6 shrink-0 text-[var(--dash-primary)]"
					/>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-sm font-medium text-[var(--dash-text)]">
							{stagedFile.name}
						</span>
						<span class="block text-xs text-[var(--dash-text-muted)]">
							{fileFacts(stagedFile.name, stagedFile.size)}
						</span>
					</span>
					<button
						type="button"
						onclick={clearFile}
						class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-error)]"
						aria-label="Remove file"
					>
						<FontAwesomeIcon icon={faTimes} class="h-3.5 w-3.5" />
					</button>
				</div>
			{/if}

			{#if noteOpen}
				<textarea
					bind:this={noteInput}
					name="content"
					bind:value={composerText}
					onpaste={onPaste}
					rows={4}
					placeholder={stagedFile
						? 'A note about this file (optional)'
						: 'Write an update, or paste an email or message…'}
					class="w-full resize-y bg-transparent px-3 py-2.5 text-sm text-[var(--dash-text)] placeholder:text-[var(--dash-text-muted)] focus:outline-none"
				></textarea>
			{/if}

			<div
				class="mt-2 flex items-center justify-between gap-2 border-t border-[var(--dash-border)] px-3 pt-2 pb-2.5"
			>
				{#if !noteOpen}
					<button
						type="button"
						onclick={() => openNote()}
						class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
					>
						<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
						Add a note
					</button>
				{:else if !stagedFile}
					<button
						type="button"
						onclick={() => fileInput?.click()}
						class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
					>
						<FontAwesomeIcon icon={faPaperclip} class="h-3 w-3" />
						Attach a file
					</button>
				{:else}
					<span></span>
				{/if}
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={resetComposer}
						disabled={saving}
						class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
					>
						Cancel
					</button>
					<button
						bind:this={submitButton}
						type="submit"
						disabled={saving || (!composerText.trim() && !stagedFile)}
						class="flex items-center gap-1.5 rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						{#if saving}
							<Spinner size="w-3 h-3" />
						{/if}
						{saving ? 'Saving…' : stagedFile && !composerText.trim() ? 'Add file' : 'Save'}
					</button>
				</div>
			</div>
		{/if}
	</div>
</form>
