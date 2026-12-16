<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowsUpDown,
		faCircleNotch,
		faGripVertical,
		faQuoteLeft
	} from '@fortawesome/free-solid-svg-icons';
	import { dragHandleZone, dragHandle } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import { refreshAll } from '$app/navigation';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import EmptyState from '../../components/EmptyState.svelte';
	import ItemCard from '../../components/ItemCard.svelte';
	import Card from '../../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let references = $derived(data.references);
	let showAddForm = $state(false);

	// Form states
	let newAuthor = $state('');
	let newAuthorPosition = $state('');
	let newAuthorEmail = $state('');
	let newAuthorPhone = $state('');
	let newText = $state('');

	function resetAddForm() {
		showAddForm = false;
		newAuthor = '';
		newAuthorPosition = '';
		newAuthorEmail = '';
		newAuthorPhone = '';
		newText = '';
	}

	function handleAddSubmit() {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') {
				resetAddForm();
			}
		};
	}

	// --- Reorder mode ---
	let reorderMode = $state(false);
	let reorderSaving = $state(false);
	interface DndItem {
		id: string;
		ref: (typeof references)[0];
		[key: string]: unknown;
	}
	let dndItems = $state<DndItem[]>([]);
	const flipDurationMs = 150;

	let canReorder = $derived(references.length > 1);

	function startReorder() {
		dndItems = references.map((ref) => ({
			id: String(ref.id),
			ref
		}));
		reorderMode = true;
	}

	function handleDndConsider(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	function handleDndFinalize(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	async function confirmReorder() {
		reorderSaving = true;
		const ids = dndItems.map((d) => parseInt(d.id)).filter((id) => !isNaN(id));
		try {
			await fetch('/api/references', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, order: ids })
			});
			await refreshAll();
		} catch {
			// silently fail
		}
		reorderSaving = false;
		reorderMode = false;
	}

	function cancelReorder() {
		reorderMode = false;
	}
</script>

<svelte:head>
	<title>References - Profile - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader
		title="References"
		icon={faQuoteLeft}
		showAddButton={!showAddForm && references.length > 0}
		addLabel="Add Reference"
		onAdd={() => (showAddForm = true)}
	/>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Add Form -->
	{#if showAddForm}
		<form
			method="POST"
			action="?/create"
			use:enhance={handleAddSubmit}
			class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
		>
			<h3 class="mb-4 font-medium text-[var(--dash-text)]">Add New Reference</h3>
			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label for="new-author" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Author Name <span class="text-[var(--dash-error)]">*</span>
						</label>
						<input
							type="text"
							id="new-author"
							name="author"
							bind:value={newAuthor}
							placeholder="e.g., John Smith"
							required
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-position"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Position
						</label>
						<input
							type="text"
							id="new-position"
							name="author_position"
							bind:value={newAuthorPosition}
							placeholder="e.g., CTO at Company Inc."
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label for="new-email" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Email Address
						</label>
						<input
							type="email"
							id="new-email"
							name="author_email"
							bind:value={newAuthorEmail}
							placeholder="e.g., john@company.com"
							autocomplete="off"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label for="new-phone" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Phone Number
						</label>
						<input
							type="tel"
							id="new-phone"
							name="author_phone"
							bind:value={newAuthorPhone}
							placeholder="e.g., +31 6 1234 5678"
							autocomplete="off"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>
				</div>

				<p class="text-xs text-[var(--dash-text-muted)]">
					Contact details are for you to hand to a recruiter who asks for references. They are never
					shown on a shared CV or resume — that keeps a quote public without publishing someone
					else's phone number.
				</p>

				<div>
					<label for="new-text" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Reference Text
					</label>
					<textarea
						id="new-text"
						name="text"
						bind:value={newText}
						rows={4}
						placeholder="Write the reference text..."
						class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					></textarea>
				</div>
			</div>

			<div class="mt-4 flex justify-end gap-2">
				<button
					type="button"
					onclick={resetAddForm}
					class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					Add Reference
				</button>
			</div>
		</form>
	{/if}

	{#if canReorder && !reorderMode && !showAddForm}
		<div class="flex justify-end">
			<button
				type="button"
				onclick={startReorder}
				class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)]"
			>
				<FontAwesomeIcon icon={faArrowsUpDown} class="h-3 w-3" />
				Reorder
			</button>
		</div>
	{/if}

	<!-- References List -->
	{#if references.length === 0 && !showAddForm}
		<EmptyState
			icon={faQuoteLeft}
			title="No references yet"
			description="Add professional references and recommendations to strengthen your profile."
			actionLabel="Add First Reference"
			onAction={() => (showAddForm = true)}
		/>
	{:else if reorderMode}
		{#snippet reorderConfirmCancel()}
			<div class="flex items-center justify-end gap-2">
				<span class="text-xs text-[var(--dash-text-muted)]">Reorder References</span>
				<button
					type="button"
					onclick={cancelReorder}
					class="rounded-lg border border-[var(--dash-border)] px-3 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={confirmReorder}
					disabled={reorderSaving}
					class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dash-success)] px-3 py-1 text-xs text-white transition-colors hover:opacity-90 disabled:opacity-70"
				>
					{#if reorderSaving}<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />{/if}
					Save
				</button>
			</div>
		{/snippet}

		{@render reorderConfirmCancel()}
		<div
			class="mt-2 space-y-2"
			use:dragHandleZone={{ items: dndItems, flipDurationMs, type: 'references' }}
			onconsider={handleDndConsider}
			onfinalize={handleDndFinalize}
		>
			{#each dndItems as dndItem (dndItem.id)}
				<div animate:flip={{ duration: flipDurationMs }}>
					<Card class="p-3 sm:p-4">
						<div class="flex items-center gap-3">
							<div use:dragHandle class="-m-1 cursor-grab touch-none p-1 active:cursor-grabbing">
								<FontAwesomeIcon
									icon={faGripVertical}
									class="h-4 w-4 flex-shrink-0 text-[var(--dash-text-muted)]"
								/>
							</div>
							<FontAwesomeIcon
								icon={faQuoteLeft}
								class="h-4 w-4 flex-shrink-0 text-[var(--dash-primary)]"
							/>
							<h3 class="truncate text-base font-semibold text-[var(--dash-text)]">
								{dndItem.ref.author || 'Untitled'}
							</h3>
							{#if dndItem.ref.author_position}
								<span class="flex-shrink-0 text-xs text-[var(--dash-text-muted)]">
									{dndItem.ref.author_position}
								</span>
							{/if}
						</div>
					</Card>
				</div>
			{/each}
		</div>
		<div class="mt-2">
			{@render reorderConfirmCancel()}
		</div>
	{:else}
		<div class="space-y-4">
			{#each references as ref (ref.id)}
				<ItemCard
					id={ref.id}
					href={resolve('/(app)/profile/(data)/references/[id]', { id: String(ref.id) })}
					icon={faQuoteLeft}
				>
					{#snippet title()}
						{ref.author}
					{/snippet}

					{#snippet subtitle()}
						{#if ref.author_position}
							{ref.author_position}
						{/if}
						{#if ref.author_email || ref.author_phone}
							<span class="mt-0.5 block text-xs text-[var(--dash-text-muted)]">
								{[ref.author_email, ref.author_phone].filter(Boolean).join(' · ')}
							</span>
						{/if}
					{/snippet}

					{#snippet dateline()}
						{#if ref.text}
							<span class="line-clamp-2 text-sm text-[var(--dash-text)] italic">"{ref.text}"</span>
						{/if}
					{/snippet}
				</ItemCard>
			{/each}
		</div>
	{/if}
</div>
