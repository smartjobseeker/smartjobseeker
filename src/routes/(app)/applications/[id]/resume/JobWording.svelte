<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { variantPreview, type WordingState } from '#lib/field-variants.ts';
	import type { DocType } from '#lib/utils/profile-doc-url.ts';

	/**
	 * A text of this job's document being rewritten where it stands: the title,
	 * the summary, a role's position. What is typed is for this job only, and
	 * the profile's own text is one click back.
	 *
	 * The element on the page belongs to the renderer, which writes its text
	 * itself, so it is not typed in: a copy of it stands in its place meanwhile
	 * and looks the same, being the same element with the same classes. Under it
	 * are the buttons. Leaving the text saves it, and Escape does not.
	 *
	 * The host page must expose `setWording`.
	 */
	let {
		wording,
		field,
		at = null,
		root,
		docType,
		baseSlug,
		locale,
		onclose
	}: {
		wording: WordingState;
		/** The element that prints it. */
		field: HTMLElement;
		/** Where it was clicked, for the cursor; null puts it at the end. */
		at?: { x: number; y: number } | null;
		/** What the buttons are placed in. */
		root: HTMLElement;
		docType: DocType;
		/** What to build on, if a change here is what creates the version. */
		baseSlug: string;
		/** The language the document is in, and so what is typed. */
		locale: string;
		onclose: () => void;
	} = $props();

	let docLabel = $derived(docType === 'cv' ? 'CV' : 'resume');
	let what = $derived(wording.label.toLowerCase().replace(/^professional /, ''));
	/** The profile's other wordings for it, which any job can use. */
	let others = $derived(wording.options.filter((o) => !o.onlyHere && o.id !== wording.pickedId));

	/** What it says now, which is what an edit starts from and Escape goes back to. */
	let before = '';
	let draft = $state('');
	let changed = $state(false);
	let showOthers = $state(false);
	let place = $state({ top: 0, left: 0 });
	/** What the form sends: 'own', 'new' or a wording's id. */
	let pick = $state('new');
	let saving = $state(false);
	let error = $state('');

	let bar = $state<HTMLElement>();
	let form = $state<HTMLFormElement>();
	let copy: HTMLElement;

	const typed = () => (copy.innerText ?? copy.textContent ?? '').replace(/\u00a0/g, ' ').trim();

	function arrange() {
		const box = root.getBoundingClientRect();
		const text = copy.getBoundingClientRect();
		const width = bar?.offsetWidth ?? 0;
		place = {
			top: text.bottom - box.top + 6,
			left: Math.max(0, Math.min(text.left - box.left, box.width - width))
		};
	}
	function oninput() {
		draft = typed();
		changed = draft !== before;
		error = '';
		asking = null;
		arrange();
	}

	/** The choice that waits for a yes, because it drops the text written for this job. */
	let asking = $state<string | null>(null);
	let written = $derived(
		changed || wording.options.some((o) => o.onlyHere && o.id === wording.pickedId)
	);
	async function replaceWith(choice: string) {
		if (!written) return send(choice);
		asking = choice;
		await tick();
		arrange();
	}

	async function send(choice: string) {
		if (saving) return;
		pick = choice;
		await tick();
		form?.requestSubmit();
	}
	const save = () => (changed && draft ? send('new') : onclose());

	function onkeydown(event: KeyboardEvent) {
		// The document has keys of its own for what can be clicked in it.
		event.stopPropagation();
		if (event.key === 'Escape') {
			event.preventDefault();
			onclose();
		} else if (event.key === 'Enter' && (!wording.multiline || event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			void save();
		}
	}
	function onOutside(event: PointerEvent) {
		const target = event.target as Node;
		if (copy.contains(target) || bar?.contains(target)) return;
		void save();
	}

	function putCursor() {
		copy.focus({ preventScroll: true });
		const range = (at && document.caretRangeFromPoint?.(at.x, at.y)) || null;
		const cursor = range && copy.contains(range.startContainer) ? range : document.createRange();
		if (cursor !== range) {
			cursor.selectNodeContents(copy);
			cursor.collapse(false);
		}
		const selection = getSelection();
		selection?.removeAllRanges();
		selection?.addRange(cursor);
	}

	onMount(() => {
		before = (field.textContent ?? '').trim();
		draft = before;
		copy = field.cloneNode(false) as HTMLElement;
		for (const name of ['data-wording', 'data-empty', 'aria-haspopup', 'aria-expanded']) {
			copy.removeAttribute(name);
		}
		copy.textContent = before;
		copy.dataset.editing = '';
		copy.setAttribute('role', 'textbox');
		copy.setAttribute('aria-label', wording.label);
		if (wording.multiline) copy.setAttribute('aria-multiline', 'true');
		copy.setAttribute('contenteditable', 'plaintext-only');
		// A browser without it still types, and only the text is read back.
		if (copy.contentEditable !== 'plaintext-only') copy.setAttribute('contenteditable', 'true');
		copy.addEventListener('input', oninput);
		copy.addEventListener('keydown', onkeydown);
		field.after(copy);
		field.style.display = 'none';
		putCursor();
		arrange();
		document.addEventListener('pointerdown', onOutside, true);
		window.addEventListener('resize', arrange);
		return () => {
			document.removeEventListener('pointerdown', onOutside, true);
			window.removeEventListener('resize', arrange);
			copy.remove();
			field.style.display = '';
		};
	});

	function submitting() {
		saving = true;
		error = '';
		copy.setAttribute('contenteditable', 'false');
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (opts?: { reset?: boolean }) => Promise<void>;
		}) => {
			if (result.type === 'success') {
				await update({ reset: false });
				onclose();
				return;
			}
			// What was typed stays, to try again with.
			saving = false;
			copy.setAttribute('contenteditable', 'true');
			error =
				typeof result.data?.error === 'string' ? result.data.error : "That didn't save. Try again.";
			await tick();
			arrange();
		};
	}
</script>

<div
	bind:this={bar}
	data-job-wording={wording.key}
	role="group"
	aria-label="Change the {what}"
	style:top="{place.top}px"
	style:left="{place.left}px"
	class="absolute z-30 max-w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs text-[var(--dash-text-secondary)] shadow-lg"
>
	<form
		method="POST"
		action="?/setWording"
		bind:this={form}
		use:enhance={submitting}
		class="flex flex-wrap items-center gap-x-3 gap-y-1"
	>
		<input type="hidden" name="entity" value={wording.entity} />
		<input type="hidden" name="entity_id" value={wording.entityId} />
		<input type="hidden" name="field" value={wording.field} />
		<input type="hidden" name="pick" value={pick} />
		<input type="hidden" name="text" value={pick === 'new' ? draft : ''} />
		<input type="hidden" name="doc_type" value={docType} />
		<input type="hidden" name="base_slug" value={baseSlug} />
		<input type="hidden" name="locale" value={locale} />

		{#if asking !== null}
			{@const choice = asking}
			<span class="text-[var(--dash-text)]">Delete your text for this job?</span>
			<button
				type="button"
				onclick={() => send(choice)}
				disabled={saving}
				class="inline-flex items-center gap-1 rounded bg-[var(--dash-error)] px-2 py-0.5 font-medium text-white hover:opacity-90 disabled:opacity-50 dark:text-black"
			>
				{#if saving}
					<FontAwesomeIcon icon={faCircleNotch} spin class="h-2.5 w-2.5" />
				{/if}
				{choice === 'own' ? `Delete and use default ${what}` : 'Delete and use the other'}
			</button>
			<button
				type="button"
				onclick={() => (asking = null)}
				disabled={saving}
				class="hover:underline"
			>
				Keep mine
			</button>
		{:else}
			<button
				type="button"
				onclick={() => send('new')}
				disabled={saving || !changed || !draft}
				class="inline-flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-0.5 font-medium text-white hover:opacity-90 disabled:opacity-50"
			>
				{#if saving}
					<FontAwesomeIcon icon={faCircleNotch} spin class="h-2.5 w-2.5" />
				{/if}
				Use for this {docLabel}
			</button>
			<button type="button" onclick={onclose} disabled={saving} class="hover:underline">
				Cancel
			</button>
			{#if wording.pickedId !== null}
				<button
					type="button"
					onclick={() => replaceWith('own')}
					disabled={saving}
					title={variantPreview(wording.own, 160) || 'Your profile has none'}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Use default {what}
				</button>
			{/if}
			{#if others.length > 0}
				<button
					type="button"
					aria-expanded={showOthers}
					onclick={() => (showOthers = !showOthers)}
					class="hover:underline"
				>
					Other wordings ({others.length})
				</button>
			{/if}
		{/if}
	</form>

	{#if showOthers && asking === null}
		<ul class="mt-1.5 max-w-[420px] space-y-1 border-t border-[var(--dash-border)] pt-1.5">
			{#each others as option (option.id)}
				<li>
					<button
						type="button"
						onclick={() => replaceWith(String(option.id))}
						disabled={saving}
						title={option.note ? `Use for: ${option.note}` : undefined}
						class="w-full rounded px-1.5 py-1 text-left text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]"
					>
						{wording.multiline ? variantPreview(option.value, 160) : option.value}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if error}
		<p role="alert" class="mt-1 text-[var(--dash-error)]">{error}</p>
	{/if}
</div>
