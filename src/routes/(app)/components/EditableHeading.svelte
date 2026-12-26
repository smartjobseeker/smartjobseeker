<script lang="ts">
	/**
	 * What a page is about, as its heading, with a pencil that turns it into a
	 * field. For a text that is read far more than it is changed: a question, the
	 * name of a letter.
	 *
	 * Saved by a button and not while typing: the AI writes from these, and half a
	 * question is not one to answer. A save that fails says so here and keeps what
	 * was typed.
	 *
	 * What is being typed is this component's own, so a page that swaps one text
	 * for another puts it in a `{#key}`.
	 */
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPencil } from '@fortawesome/free-solid-svg-icons';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import { refreshAfterSave } from './text-editor';

	interface Props {
		/** What is stored, which is what the field opens with. */
		value: string;
		/** What the heading says where nothing is stored. The field shows it as its placeholder. */
		fallback?: string;
		/** The form action that saves it, and the field it reads. */
		action: string;
		name: string;
		/** What the field holds, e.g. "Question". */
		label: string;
		/** What the pencil does, e.g. "Edit question". */
		editLabel: string;
		/** It can't be saved empty. */
		required?: boolean;
		/** Text that can run over several lines. Enter then starts one, and Ctrl/Cmd+Enter saves. */
		multiline?: boolean;
		/** Runs before a save is sent, and can cancel it. */
		beforeSave?: SubmitFunction;
	}

	let {
		value,
		fallback = '',
		action,
		name,
		label,
		editLabel,
		required = false,
		multiline = false,
		beforeSave
	}: Props = $props();

	/** Longer than this is a paragraph, which is hard to read in the larger size. */
	const LONG = 200;

	let editing = $state(false);
	let draft = $state('');
	let saving = $state(false);
	let error = $state('');

	let heading = $derived(value.trim() || fallback);
	let empty = $derived(required && !draft.trim());

	let form = $state<HTMLFormElement>();
	let pencil = $state<HTMLButtonElement>();

	function open() {
		draft = value;
		error = '';
		editing = true;
	}

	async function close() {
		// Back to the pencil, unless the user went on to something else meanwhile.
		const focused = document.activeElement;
		const hadFocus = !focused || focused === document.body || form?.contains(focused);
		editing = false;
		await tick();
		if (hadFocus) pencil?.focus();
	}

	function focusAtEnd(field: HTMLInputElement | HTMLTextAreaElement) {
		field.focus();
		field.setSelectionRange(field.value.length, field.value.length);
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (e.key === 'Escape') {
			// Handled here: the assistant panel closes on an Escape nobody took.
			e.preventDefault();
			if (!saving) void close();
		} else if (e.key === 'Enter' && multiline && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			if (!empty) form?.requestSubmit();
		}
	}

	const save: SubmitFunction = async (input) => {
		if (saving || empty) return input.cancel();
		if (draft.trim() === value.trim()) {
			input.cancel();
			return close();
		}

		error = '';
		saving = true;
		let cancelled = false;
		await beforeSave?.({
			...input,
			cancel: () => {
				cancelled = true;
				input.cancel();
			}
		});
		if (cancelled) {
			saving = false;
			return;
		}

		return async ({ result, update }) => {
			try {
				// Not left to `update`, which shows the error page and loses the text.
				if (result.type === 'failure' || result.type === 'error') {
					const reason = result.type === 'failure' ? result.data?.error : null;
					error =
						typeof reason === 'string'
							? reason
							: "That change couldn't be saved. Please try again.";
					return;
				}
				await refreshAfterSave()({ update });
				await close();
			} finally {
				saving = false;
			}
		};
	};

	const FIELD =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 text-base focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

{#if editing}
	<form bind:this={form} method="POST" {action} use:enhance={save} class="space-y-2">
		{#if multiline}
			<AutoGrowTextarea
				{name}
				bind:value={draft}
				placeholder={fallback}
				aria-label={label}
				readonly={saving}
				{onkeydown}
				class={FIELD}
				{@attach focusAtEnd}
			/>
		{:else}
			<input
				{name}
				bind:value={draft}
				placeholder={fallback}
				aria-label={label}
				readonly={saving}
				autocomplete="off"
				{onkeydown}
				class={FIELD}
				{@attach focusAtEnd}
			/>
		{/if}
		{#if error}
			<p role="alert" class="text-sm text-[var(--dash-error)]">{error}</p>
		{/if}
		<div class="flex items-center gap-2">
			<button
				type="submit"
				disabled={saving || empty}
				class="rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{saving ? 'Saving…' : 'Save'}
			</button>
			<button
				type="button"
				disabled={saving}
				onclick={close}
				class="rounded-lg px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				Cancel
			</button>
		</div>
	</form>
{:else}
	<div class="flex items-start gap-2">
		<h2
			class="min-w-0 font-bold break-words whitespace-pre-line text-[var(--dash-text)] {heading.length >
			LONG
				? 'text-lg'
				: 'text-xl'}"
		>
			{heading}
		</h2>
		<button
			bind:this={pencil}
			type="button"
			onclick={open}
			title={editLabel}
			aria-label={editLabel}
			class="shrink-0 p-1.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
		</button>
	</div>
{/if}
