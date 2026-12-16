<!--
	A translatable field that can also hold alternative wordings, with a tab per
	wording: "Default" is the profile's own value, and each alternative is a tab
	beside it that edits that wording in the same full-size input.

	Two switches, and they are independent. The language tabs in the header pick
	which language every field on the page shows; the wording tabs under the
	label pick which wording THIS field edits. A wording has its own
	translations (keyed on its row, see FIELD_VARIANT_ENTITY), so the Dutch of
	an alternative is the Dutch tab on that alternative's tab, which is why the
	two cannot be one row of tabs.

	It edits the LIBRARY, not any document. A wording reaches a resume when a
	version picks it (VersionWordings.svelte, or the job's own document page),
	or when a tailored version chooses it, and the line under an alternative
	says so, because "add an alternative summary" otherwise reads as "change my
	summary".

	Until a field has an alternative, it looks exactly like any other field,
	with one small link under it: an advanced control on a page whose job is the
	basics.

	Alternatives save as they are typed, like the rest of the page. Adding one
	writes it at once, as a copy of the default, because an alternative is
	almost always an edit of the default rather than a blank page.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { untrack } from 'svelte';
	import { faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import {
		FIELD_VARIANT_ENTITY,
		FIELD_VARIANT_VALUE,
		variantField,
		type FieldVariant,
		type VariantEntity
	} from '#lib/field-variants.ts';

	interface Props {
		/** Whose field: the profile's own, or one role's. Also the translations' entity name. */
		entity: VariantEntity;
		/** That row's id: the profile's, or the role's. */
		id: number;
		field: string;
		label: string;
		/** The profile's own value, the Default tab (bindable, owned by the parent form). */
		value: string;
		/** This field's alternatives, owned by the parent so one fetch feeds every field on the page. */
		variants: FieldVariant[];
		/** Called after an alternative is added, saved or deleted, so the parent can fetch again. */
		onchange: () => void;
		multiline?: boolean;
		rows?: number;
		maxRows?: number;
		placeholder?: string;
		hint?: string;
		required?: boolean;
		autocomplete?: 'on' | 'off';
		/** Shown under the Default tab only: it is about the profile's own value. */
		children?: Snippet;
	}

	let {
		entity,
		id,
		field,
		label,
		value = $bindable(),
		variants,
		onchange,
		multiline = false,
		rows = 3,
		maxRows,
		placeholder,
		hint,
		required = false,
		autocomplete,
		children
	}: Props = $props();

	const SAVE_DEBOUNCE_MS = 700;

	// The field's own placeholder, or the registry's, so an alternative's box
	// says what goes in it even where the page's field has none (a role's title).
	const hintText = $derived(placeholder ?? variantField(entity, field)?.placeholder);

	/** The wording being edited: an alternative's id, or null for the Default tab. */
	let selected = $state<number | null>(null);

	// Rows this component added that the parent's list does not hold yet. The
	// parent fetches again on `onchange`, and until that lands the new tab would
	// otherwise not exist to be selected.
	let created = $state<FieldVariant[]>([]);
	const known = $derived([
		...variants,
		...created.filter((c) => !variants.some((v) => v.id === c.id))
	]);
	const current = $derived(known.find((v) => v.id === selected) ?? null);

	// What is being typed, per alternative. Seeded once from the row when its tab
	// first opens, then owned here: the parent's list refreshes after every save,
	// and re-seeding from it would put back what was there a keystroke ago.
	let drafts = $state<Record<number, { label: string; value: string; note: string }>>({});
	let status = $state<Record<number, 'saving' | 'saved' | 'error'>>({});
	let error = $state('');
	let busy = $state(false);
	const timers: Record<number, ReturnType<typeof setTimeout>> = {};

	function open(v: FieldVariant | null) {
		error = '';
		if (v && !drafts[v.id]) drafts[v.id] = { label: v.label, value: v.value, note: v.note ?? '' };
		selected = v?.id ?? null;
	}

	/** A draft says something the row does not, after the server's own clean-up. */
	function differs(v: FieldVariant, d: { label: string; value: string; note: string }): boolean {
		return (
			(d.label.trim() || 'Alternative') !== v.label ||
			d.value.trim() !== v.value ||
			(d.note.trim() || null) !== (v.note ?? null)
		);
	}

	async function save(variantId: number) {
		delete timers[variantId];
		const d = drafts[variantId];
		if (!d) return;
		// The server refuses an empty wording (the way to say "use my own value"
		// is to pick none), so an emptied box waits for text instead.
		if (!d.value.trim()) return;
		status[variantId] = 'saving';
		try {
			const res = await fetch('/api/field-variants', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: variantId, label: d.label, value: d.value, note: d.note })
			});
			status[variantId] = res.ok ? 'saved' : 'error';
			if (res.ok) onchange();
		} catch {
			status[variantId] = 'error';
		}
	}

	function flush(variantId: number) {
		if (timers[variantId]) {
			clearTimeout(timers[variantId]);
			void save(variantId);
		}
	}

	// Save the open alternative a moment after it stops changing.
	$effect(() => {
		if (!current) return;
		const d = drafts[current.id];
		if (!d || !differs(current, d)) return;
		const target = current.id;
		untrack(() => {
			if (timers[target]) clearTimeout(timers[target]);
			timers[target] = setTimeout(() => void save(target), SAVE_DEBOUNCE_MS);
		});
	});

	// Leaving the page saves what is still waiting rather than dropping it.
	$effect(() => () => {
		for (const k of Object.keys(timers)) flush(Number(k));
	});

	async function add() {
		error = '';
		if (!value.trim()) {
			error = 'Write the field first: an alternative starts as a copy of it.';
			return;
		}
		busy = true;
		try {
			const res = await fetch('/api/field-variants', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entity,
					entityId: id,
					field,
					label: `Alternative ${known.length + 1}`,
					value
				})
			});
			if (!res.ok) {
				error = (await res.text().catch(() => '')) || 'Could not add an alternative';
				return;
			}
			const variant = (await res.json()).variant as FieldVariant;
			created.push(variant);
			open(variant);
			onchange();
		} catch {
			error = 'Could not add an alternative';
		} finally {
			busy = false;
		}
	}

	async function remove(v: FieldVariant) {
		const name = drafts[v.id]?.label.trim() || v.label;
		if (
			!confirm(`Delete the “${name}” wording? Any version using it goes back to your own value.`)
		) {
			return;
		}
		if (timers[v.id]) clearTimeout(timers[v.id]);
		delete timers[v.id];
		busy = true;
		try {
			const res = await fetch('/api/field-variants', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: v.id })
			});
			if (!res.ok) {
				error = 'Could not delete';
				return;
			}
			created = created.filter((c) => c.id !== v.id);
			delete drafts[v.id];
			open(null);
			onchange();
		} catch {
			error = 'Could not delete';
		} finally {
			busy = false;
		}
	}

	const tabName = (v: FieldVariant) => drafts[v.id]?.label.trim() || v.label;

	const inputClass =
		'w-full px-2.5 py-1.5 text-sm border border-[var(--dash-border)] rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)] focus:border-transparent';
</script>

<!--
	Which field this is, as an attribute rather than a position: the e2e test
	once reached the summary's editor with `.last()` and drove About Me for ten
	days after it was added below. A control repeated once per field needs to be
	addressable by that field.
-->
<div data-field-variants={field}>
	{#if current && drafts[current.id]}
		<TranslatableField
			entity={FIELD_VARIANT_ENTITY}
			id={current.id}
			field={FIELD_VARIANT_VALUE}
			{label}
			{multiline}
			{rows}
			{maxRows}
			placeholder={hintText}
			autocomplete="off"
			bind:value={drafts[current.id].value}
			onblur={() => flush(current.id)}
			toolbar={wordingTabs}
		/>
		<div class="mt-1.5 grid gap-1.5 sm:grid-cols-2">
			<label class="block">
				<span class="mb-0.5 block text-xs text-[var(--dash-text-secondary)]">Name</span>
				<input
					type="text"
					bind:value={drafts[current.id].label}
					onblur={() => flush(current.id)}
					placeholder="e.g. “Backend-leaning”"
					class={inputClass}
				/>
			</label>
			<label class="block">
				<span class="mb-0.5 block text-xs text-[var(--dash-text-secondary)]">Use it for</span>
				<input
					type="text"
					bind:value={drafts[current.id].note}
					onblur={() => flush(current.id)}
					placeholder="e.g. “agency and consultancy roles”"
					class={inputClass}
				/>
			</label>
		</div>
		<div class="mt-1.5 flex items-start justify-between gap-3">
			<p class="text-[11px] text-[var(--dash-text-secondary)]">
				This wording changes no document on its own: pick it on a resume version, or let a tailored
				version choose it. “Use it for” is what tailoring matches against the job.
			</p>
			<span class="flex shrink-0 items-center gap-2">
				<span
					class="text-xs {status[current.id] === 'error'
						? 'text-[var(--dash-error)]'
						: 'text-[var(--dash-text-muted)]'}"
				>
					{#if !drafts[current.id].value.trim()}
						Needs some text
					{:else if status[current.id] === 'saving'}
						Saving…
					{:else if status[current.id] === 'error'}
						Save failed
					{:else if status[current.id] === 'saved'}
						Saved
					{/if}
				</span>
				<button
					type="button"
					onclick={() => remove(current)}
					disabled={busy}
					class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-error)] disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" /> Delete
				</button>
			</span>
		</div>
	{:else}
		<TranslatableField
			{entity}
			{id}
			{field}
			{label}
			{multiline}
			{rows}
			{maxRows}
			placeholder={hintText}
			{hint}
			{required}
			{autocomplete}
			bind:value
			toolbar={known.length > 0 ? wordingTabs : undefined}
		/>
		{@render children?.()}
		{#if known.length === 0}
			<button
				type="button"
				onclick={add}
				disabled={busy}
				class="mt-1 text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-primary)] hover:underline disabled:opacity-50"
			>
				+ Add an alternative wording
			</button>
		{/if}
	{/if}
	{#if error}
		<p class="mt-1 text-xs text-[var(--dash-error)]">{error}</p>
	{/if}
</div>

{#snippet wordingTabs()}
	<div class="mb-1 flex flex-wrap items-center gap-1" role="tablist" aria-label="{label} wordings">
		<button
			type="button"
			role="tab"
			aria-selected={selected === null}
			onclick={() => open(null)}
			class="rounded-full border px-2 py-0.5 text-[11px] transition-colors
				{selected === null
				? 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white'
				: 'border-[var(--dash-border)] text-[var(--dash-text-muted)] hover:border-[var(--dash-primary)]'}"
		>
			Default
		</button>
		{#each known as v (v.id)}
			<button
				type="button"
				role="tab"
				aria-selected={selected === v.id}
				title={v.note ? `Use for: ${v.note}` : undefined}
				onclick={() => open(v)}
				class="max-w-48 truncate rounded-full border px-2 py-0.5 text-[11px] transition-colors
					{selected === v.id
					? 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white'
					: 'border-[var(--dash-border)] text-[var(--dash-text-muted)] hover:border-[var(--dash-primary)]'}"
			>
				{tabName(v)}
			</button>
		{/each}
		<button
			type="button"
			onclick={add}
			disabled={busy}
			aria-label="Add an alternative wording"
			title="Add an alternative wording"
			class="rounded-full border border-dashed border-[var(--dash-border)] px-1.5 py-0.5 text-[11px] text-[var(--dash-text-muted)] hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)] disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
		</button>
	</div>
{/snippet}
