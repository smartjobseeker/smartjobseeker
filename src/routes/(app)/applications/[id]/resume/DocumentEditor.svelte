<script lang="ts">
	/**
	 * This job's document as it prints, changed on the page itself. What is on it
	 * is taken off by clicking it; what is left out stands faded where it would
	 * print, and is put on the same way.
	 *
	 * It draws the document with the public page's own renderer, in the template
	 * and language it goes out in, so there is no second idea here of what a
	 * resume looks like (see document-editing.ts for how the two meet). What an
	 * item is and why it is on or off comes from `items`, which asks the filter
	 * the renderer uses.
	 *
	 * It works before a tailored version exists: the first change on a general
	 * version makes one that builds on it.
	 *
	 * Without `items` or `contacts` the document is only shown.
	 *
	 * The host page must expose `setItemState`, `setContact`, `addSkillWord`,
	 * `removeSkillWord` and `setWording`.
	 */
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
	import type { ComponentProps } from 'svelte';
	import {
		rowId,
		setDocumentEditing,
		type EditAttributes
	} from '#lib/components/document-editing.ts';
	import PublicDocument from '#lib/components/PublicDocument/PublicDocument.svelte';
	import { CONTACT_ENTITY, type ContactState } from '#lib/resume-contact-fields.ts';
	import { BASE_LOCALE } from '#lib/resume-translations.ts';
	import { variantTargetKey, type WordingState } from '#lib/field-variants.ts';
	import type { ItemGroup, ItemRow, SkillWordRow } from '#lib/tailoring.ts';
	import type { DocType } from '#lib/utils/profile-doc-url.ts';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import AddSkillWord from './AddSkillWord.svelte';
	import JobWording from './JobWording.svelte';

	let {
		document: doc,
		items,
		contacts = [],
		wordings = [],
		suggestions = [],
		docType,
		baseSlug
	}: {
		/** The document as its own page gets it, with the rows it leaves out. */
		document: ComponentProps<typeof PublicDocument>;
		items: ItemGroup[];
		contacts?: ContactState[];
		wordings?: WordingState[];
		/** The job's words for skills they have under another name, not on it yet. */
		suggestions?: {
			skill: string;
			from: string | null;
			categoryId: number | null;
			anchorSkillId: number | null;
			carriedBy: string | null;
		}[];
		docType: DocType;
		/** What to build on, if the first change here is what creates the version. */
		baseSlug: string;
	} = $props();

	let showLeftOut = $state(true);
	/** Skill groups showing the skills kept off every document. */
	let unfolded = $state<number[]>([]);

	/** One thing that can be clicked, by the key its element carries. */
	interface Target {
		on: boolean;
		label: string;
		reason: string;
		/** What it is, when a click takes more with it than itself. */
		noun?: 'role' | 'group';
		/** The role or group it is in. */
		parent?: ItemGroup;
		row?: ItemRow;
		word?: SkillWordRow;
	}
	const keyOf = (entityType: string, id: number | string) => `${entityType}:${id}`;

	const targets = $derived.by(() => {
		// Built and handed over whole, so it needs no reactivity of its own.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const map = new Map<string, Target>();
		for (const { key, label, on } of contacts) {
			map.set(keyOf(CONTACT_ENTITY, key), { on, label, reason: '' });
		}
		for (const group of items) {
			const parent = group.entityType && group.entityId !== null ? group : undefined;
			if (parent) {
				map.set(keyOf(group.entityType as string, group.entityId as number), {
					on: group.on,
					label: group.title,
					reason: '',
					noun: group.section === 'skills' ? 'group' : 'role'
				});
			}
			for (const row of group.rows) {
				map.set(keyOf(row.entityType, row.entityId), {
					on: row.on,
					label: row.label,
					reason: row.reason,
					parent,
					row
				});
			}
			// The page carries a word as a skill with the word's own id, negated.
			for (const word of group.words ?? []) {
				map.set(keyOf(OVERRIDE_ENTITIES.skill, -word.id), {
					on: true,
					label: word.name,
					reason: [word.reason, word.inherited ? 'from the version this one builds on' : '']
						.filter(Boolean)
						.join('. '),
					parent,
					word
				});
			}
		}
		return map;
	});
	/** Whether it prints: what is in a hidden role or group doesn't, whatever its own state. */
	const prints = (target: Target) => target.on && target.parent?.on !== false;
	const targetOf = (entityType: string, row: object): Target | undefined => {
		const id = rowId(row);
		return id === undefined ? undefined : targets.get(keyOf(entityType, id));
	};
	/** Groups with nothing but those are not folded: folded, the group itself would go. */
	const onlyKeptOff = $derived(
		new Set(
			items
				.filter(
					(g) =>
						g.section === 'skills' &&
						!g.words?.length &&
						g.rows.length > 0 &&
						g.rows.every((r) => r.profileOnly && !r.on)
				)
				.map((g) => g.entityId)
		)
	);
	const foldedAway = (target: Target) =>
		!!target.row?.profileOnly &&
		!target.on &&
		target.parent?.section === 'skills' &&
		!onlyKeptOff.has(target.parent.entityId) &&
		!unfolded.includes(target.parent.entityId as number);

	/** One the profile leaves empty and has no wordings for is not offered. */
	const wordingOf = $derived(
		new Map(
			(items.length > 0 ? wordings : [])
				.filter((w) => w.own.trim() !== '' || w.options.length > 0)
				.map((w) => [w.key, w])
		)
	);
	const wordingFor = (entity: string, row: object, field: string) => {
		const id = rowId(row);
		return typeof id === 'number' ? wordingOf.get(variantTargetKey(entity, id, field)) : undefined;
	};

	const OFF: EditAttributes = { 'data-off': '' };
	setDocumentEditing({
		decide(entityType, id) {
			const target = targets.get(keyOf(entityType, id));
			if (!target || target.word) return undefined;
			return target.on || (showLeftOut && !foldedAway(target));
		},
		item(entityType, row) {
			const target = targetOf(entityType, row);
			if (!target) return {};
			if (target.word?.inherited) return { title: target.reason };
			const key = keyOf(entityType, rowId(row) as number | string);
			return {
				...(target.on ? {} : OFF),
				'data-switch': key,
				'data-pending': pending === key ? '' : undefined,
				role: 'button',
				tabindex: 0,
				'aria-pressed': prints(target),
				'aria-label': `${prints(target) ? 'Hide' : 'Show'} ${target.label}`
			};
		},
		group: (entityType, row) => (targetOf(entityType, row)?.on === false ? OFF : {}),
		section: (entityType, rows) =>
			rows.length > 0 && rows.every((row) => targetOf(entityType, row)?.on === false) ? OFF : {},
		wording(entity, row, field) {
			const wording = wordingFor(entity, row, field);
			if (!wording) return {};
			const what = wording.label.toLowerCase();
			return {
				'data-wording': wording.key,
				'data-empty': `Add a ${what}`,
				role: 'button',
				tabindex: 0,
				'aria-label': `Change the ${what}`
			};
		},
		offers: (entity, row, field) => showLeftOut && !!wordingFor(entity, row, field),
		// Only with something to change: a snippet that prints nothing still
		// leaves its place in the document.
		get skillsEnd() {
			return items.length > 0 ? skillsEnd : undefined;
		},
		get afterSkills() {
			return suggestions.length > 0 ? afterSkills : undefined;
		}
	});

	// ── What is pointed at, and what is being reworded ──
	let root = $state<HTMLElement>();
	interface Place {
		key: string;
		top: number;
		left: number;
	}
	/** `held` on a touch screen, where it stays and has the button in it. */
	let tip = $state<(Place & { held: boolean }) | null>(null);
	interface Edited {
		key: string;
		field: HTMLElement;
		/** Where it was clicked; null from the keyboard. */
		at: { x: number; y: number } | null;
	}
	let editing = $state.raw<Edited | null>(null);
	const tipTarget = $derived(tip ? targets.get(tip.key) : undefined);
	const editedWording = $derived(editing ? wordingOf.get(editing.key) : undefined);

	/** Under the element, kept inside the box this draws in. */
	function place(el: Element, key: string, width: number): Place {
		const box = (root as HTMLElement).getBoundingClientRect();
		const at = el.getBoundingClientRect();
		return {
			key,
			top: at.bottom - box.top + 4,
			left: Math.max(0, Math.min(at.left - box.left, box.width - width))
		};
	}
	const closest = (event: Event, selector: string) =>
		event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;

	function show(event: Event) {
		if (tip?.held || editing) return;
		const el = closest(event, '[data-switch]');
		tip = el ? { ...place(el, el.dataset.switch as string, 260), held: false } : null;
	}
	function hide() {
		if (!tip?.held) tip = null;
	}

	let touching = false;
	function activate(event: Event) {
		// The document's own links go nowhere here: Open is for that.
		if (closest(event, 'a')) event.preventDefault();
		// Still open while its text is being saved: this click is what ended it.
		if (editing) return;
		const reworded = closest(event, '[data-wording]');
		if (reworded) {
			tip = null;
			const clicked = event instanceof MouseEvent && event.detail > 0;
			editing = {
				key: reworded.dataset.wording as string,
				field: reworded,
				at: clicked ? { x: event.clientX, y: event.clientY } : null
			};
			return;
		}
		const el = closest(event, '[data-switch]');
		const key = el?.dataset.switch;
		if (!el || !key) {
			tip = null;
			return;
		}
		// No pointer to hover with: the first tap says what it is and offers it.
		if (touching && event.type === 'click') {
			tip = tip?.held && tip.key === key ? null : { ...place(el, key, 260), held: true };
			return;
		}
		flip(key);
	}
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		if (!(event.target as HTMLElement).matches('[data-switch], [data-wording]')) return;
		event.preventDefault();
		activate(event);
	}

	/** One listener for the whole document: its elements are the renderer's. */
	function interactive(node: HTMLElement) {
		const pointer = (event: PointerEvent) => (touching = event.pointerType === 'touch');
		const over = (event: PointerEvent) => event.pointerType !== 'touch' && show(event);
		node.addEventListener('pointerdown', pointer);
		node.addEventListener('pointerover', over);
		node.addEventListener('pointerleave', hide);
		node.addEventListener('focusin', focused);
		node.addEventListener('focusout', hide);
		node.addEventListener('click', activate);
		node.addEventListener('keydown', onkeydown);
	}
	const focused = (event: FocusEvent) =>
		(event.target as Element).matches(':focus-visible') && show(event);

	// ── Saving ──
	let pending = $state<string | null>(null);
	let failed = $state('');
	let stateForm = $state<HTMLFormElement>();
	let contactForm = $state<HTMLFormElement>();
	let wordForm = $state<HTMLFormElement>();
	let sent = $state({
		entityType: '',
		entityId: '',
		on: '',
		withinType: '',
		withinId: '',
		wordId: ''
	});

	async function flip(key: string) {
		const target = targets.get(key);
		if (!target || pending) return;
		pending = key;
		failed = '';
		// Kept under the pointer, where it then says how to undo it.
		if (tip?.held || (target.on && !showLeftOut)) tip = null;
		// In a role or group that is hidden, a click shows that along with it.
		const hidden = target.parent?.on === false ? target.parent : null;
		// Of itself it is shown already, or it is a word, which has no such state.
		const alone = hidden && target.on;
		// The first: the key of a profile on another site has one of its own.
		const at = key.indexOf(':');
		sent = {
			entityType: alone ? (hidden.entityType as string) : key.slice(0, at),
			entityId: alone ? String(hidden.entityId) : key.slice(at + 1),
			on: prints(target) ? '0' : '1',
			withinType: hidden && !alone ? (hidden.entityType as string) : '',
			withinId: hidden && !alone ? String(hidden.entityId) : '',
			wordId: String(target.word?.id ?? '')
		};
		await tick();
		const form =
			sent.entityType === CONTACT_ENTITY
				? contactForm
				: target.word && !hidden
					? wordForm
					: stateForm;
		form?.requestSubmit();
	}
	const saving = () => {
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (opts?: { reset?: boolean }) => Promise<void>;
		}) => {
			await update({ reset: false });
			if (result.type !== 'success') {
				failed =
					typeof result.data?.error === 'string'
						? result.data.error
						: "That didn't save. Try again.";
			}
			pending = null;
		};
	};

	// ── What stands after the skills ──
	const skillGroups = $derived(items.filter((g) => g.section === 'skills' && g.entityId !== null));
	const groupOf = (row: object) => skillGroups.find((g) => g.entityId === rowId(row));
	const keptOff = (group: ItemGroup) => group.rows.filter((r) => r.profileOnly && !r.on).length;
	function fold(id: number) {
		unfolded = untrack(() =>
			unfolded.includes(id) ? unfolded.filter((other) => other !== id) : [...unfolded, id]
		);
	}
	/**
	 * A profile can hold two groups under one name on purpose, one per version. A
	 * switch here can put the second one on as well, and the heading then prints
	 * twice. Said rather than prevented: swapping them takes a moment with both.
	 */
	const repeated = (group: ItemGroup) =>
		group.on &&
		skillGroups.filter(
			(g) => g.on && g.title.trim().toLowerCase() === group.title.trim().toLowerCase()
		).length > 1;
	/** Where a suggested word can go: the groups that print, with the skills each prints. */
	const wordGroups = $derived(
		skillGroups
			.filter((g) => g.on)
			.map((g) => ({
				id: g.entityId as number,
				name: g.title,
				skills: g.rows.filter((r) => r.on).map((r) => ({ id: r.entityId, name: r.label }))
			}))
	);
</script>

{#snippet skillsEnd(row: object)}
	{@const group = groupOf(row)}
	{#if group}
		{@const more = showLeftOut && !onlyKeptOff.has(group.entityId) ? keptOff(group) : 0}
		{#if more > 0}
			{@const open = unfolded.includes(group.entityId as number)}
			<button
				type="button"
				aria-expanded={open}
				title="Kept off all your documents"
				onclick={() => fold(group.entityId as number)}
				class="editor-aside ml-1 hover:underline"
			>
				{open ? 'fewer' : `+${more} more`}
			</button>
		{/if}
		{#if repeated(group)}
			<span class="editor-aside block !text-[var(--dash-warning)]">
				<FontAwesomeIcon icon={faTriangleExclamation} class="inline h-2.5 w-2.5" />
				“{group.title}” prints twice
			</span>
		{/if}
	{/if}
{/snippet}

{#snippet afterSkills()}
	<div class="editor-aside mt-2 mb-4 flex flex-wrap items-center gap-1">
		<span class="mr-1">Also in the job:</span>
		{#each suggestions as word (word.skill)}
			<AddSkillWord
				skill={word.skill}
				from={word.from}
				carriedBy={word.carriedBy}
				groups={wordGroups}
				suggested={word.categoryId}
				anchor={word.anchorSkillId}
				{docType}
				{baseSlug}
			/>
		{/each}
	</div>
{/snippet}

{#if items.length > 0 || contacts.length > 0}
	<div
		class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[var(--dash-text-secondary)]"
	>
		<span>Click on anything you want to change for this job.</span>
		<label class="flex items-center gap-1.5">
			<input type="checkbox" bind:checked={showLeftOut} />
			Show hidden items
		</label>
	</div>
	<form hidden method="POST" action="?/setItemState" bind:this={stateForm} use:enhance={saving}>
		<input type="hidden" name="entity_type" value={sent.entityType} />
		<input type="hidden" name="entity_id" value={sent.entityId} />
		<input type="hidden" name="doc_type" value={docType} />
		<input type="hidden" name="base_slug" value={baseSlug} />
		<input type="hidden" name="on" value={sent.on} />
		<input type="hidden" name="within_type" value={sent.withinType} />
		<input type="hidden" name="within_id" value={sent.withinId} />
	</form>
	<form hidden method="POST" action="?/setContact" bind:this={contactForm} use:enhance={saving}>
		<input type="hidden" name="contact" value={sent.entityId} />
		<input type="hidden" name="doc_type" value={docType} />
		<input type="hidden" name="base_slug" value={baseSlug} />
		<input type="hidden" name="on" value={sent.on} />
	</form>
	<form hidden method="POST" action="?/removeSkillWord" bind:this={wordForm} use:enhance={saving}>
		<input type="hidden" name="word_id" value={sent.wordId} />
	</form>
{/if}
{#if failed}
	<p role="alert" class="mb-2 text-xs text-[var(--dash-error)]">{failed}</p>
{/if}

<div class="relative" bind:this={root}>
	<div class="desk" use:interactive>
		<!-- A template's sheet stays white in dark mode, so what we put on it is
		     drawn in the light theme's colours. -->
		<div class="sheet" class:theme-light={doc.template}><PublicDocument {...doc} /></div>
	</div>

	{#if tip && tipTarget}
		<div
			role={tip.held ? undefined : 'tooltip'}
			style:top="{tip.top}px"
			style:left="{tip.left}px"
			class="absolute z-30 max-w-[260px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-2.5 py-1.5 text-xs text-[var(--dash-text)] shadow-lg {tip.held
				? ''
				: 'pointer-events-none'}"
		>
			{#snippet what(target: Target)}
				{prints(target) ? 'Hide' : 'Show'}{target.noun ? ` this ${target.noun}` : ''}
			{/snippet}
			{#if tip.held}
				{@const key = tip.key}
				<button
					type="button"
					onclick={() => flip(key)}
					class="font-medium text-[var(--dash-primary)]"
				>
					{@render what(tipTarget)}
				</button>
			{:else}
				<span class="font-medium">{@render what(tipTarget)}</span>
			{/if}
			<!-- Why it is shown is no answer while its role keeps it off the page. -->
			{#if tipTarget.reason && prints(tipTarget) === tipTarget.on}
				<span class="block text-[var(--dash-text-secondary)]">{tipTarget.reason}</span>
			{/if}
			{#if tipTarget.parent && !tipTarget.parent.on}
				<span class="block text-[var(--dash-text-secondary)]">
					Shows its {tipTarget.parent.section === 'skills' ? 'group' : 'role'} too
				</span>
			{/if}
		</div>
	{/if}

	{#if editing && editedWording && root}
		{#key editing}
			<JobWording
				wording={editedWording}
				field={editing.field}
				at={editing.at}
				{root}
				{docType}
				{baseSlug}
				locale={doc.locale ?? BASE_LOCALE}
				onclose={() => (editing = null)}
			/>
		{/key}
	{/if}
</div>

<style>
	/* The desk the sheet lies on, as on the document's own page. A template's
	   sheet has no phone layout, so it scrolls sideways rather than squeezing. */
	.desk {
		overflow-x: auto;
		border-radius: 0.5rem;
		background: #e9e9ec;
		padding: 1rem;
	}
	.sheet :global(.document-sheet) {
		width: auto;
		max-width: 782px;
	}
	.sheet :global(.resume) {
		min-width: 40rem;
		background: #fff;
		margin-block: 0;
	}
	/* Dark, in the colours of the document's own page (p/[slug]/(document)).
	   Only the built-in sheet: a template's colours are its own, and it prints
	   on white. */
	:global(html.theme-dark) .desk {
		background: #0e1114;
	}
	:global(html.theme-dark) .sheet :global(.document-sheet) {
		background: #1c2026;
		color: #e4e7eb;
	}
	:global(html.theme-dark) .sheet :global(.document-sheet a:hover) {
		color: #a3adb8;
	}
	:global(html.theme-dark) .sheet :global(.document-sheet .border-slate-300) {
		border-color: #4b5563;
	}
	@media (width < 40rem) {
		.desk {
			padding: 0.5rem;
		}
	}

	.sheet :global(:is([data-switch], [data-wording])) {
		cursor: pointer;
		border-radius: 2px;
	}
	.sheet :global(:is([data-switch], [data-wording]):hover) {
		background: rgb(99 102 241 / 0.14);
	}
	:global(html.theme-dark)
		.sheet
		:global(.document-sheet :is([data-switch], [data-wording]):hover) {
		background: rgb(129 140 248 / 0.24);
	}
	.sheet :global(:is([data-switch], [data-wording]):focus-visible) {
		outline: 2px solid rgb(99 102 241);
		outline-offset: 1px;
	}
	/* Being typed in: a copy of what the document prints there (JobWording). */
	.sheet :global([data-editing]) {
		cursor: text;
		min-width: 4rem;
		border-radius: 2px;
		outline: 2px solid rgb(99 102 241);
		outline-offset: 2px;
		white-space: pre-wrap;
	}
	.sheet :global([data-editing][contenteditable='false']) {
		opacity: 0.6;
	}
	.sheet :global([data-wording]:empty::before) {
		content: attr(data-empty);
		opacity: 0.45;
	}
	/* Left out. Once, however deep: a line in a role that is off is as faded as
	   the role. */
	.sheet :global([data-off]:not([data-off] [data-off])) {
		opacity: 0.4;
	}
	.sheet :global([data-switch][data-off]:not([data-off] [data-off]):hover) {
		opacity: 0.6;
	}
	.sheet :global([data-pending]) {
		animation: saving 0.8s ease-in-out infinite alternate;
	}
	@keyframes saving {
		to {
			opacity: 0.2;
		}
	}
	/* Ours, not the document's: in the app's letter, whatever the template's is. */
	.sheet :global(.editor-aside) {
		font-family: var(--default-font-family, sans-serif);
		font-size: 10px;
		font-weight: 400;
		color: var(--dash-text-secondary);
	}
</style>
