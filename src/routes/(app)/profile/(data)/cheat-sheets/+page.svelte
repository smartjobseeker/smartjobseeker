<script lang="ts">
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowsUpDown,
		faCircleNotch,
		faGripVertical,
		faPlus,
		faStickyNote,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import { dragHandleZone, dragHandle } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import Card from '../../../components/Card.svelte';
	import EmptyState from '../../components/EmptyState.svelte';
	import ItemCard from '../../components/ItemCard.svelte';
	import EntryMeta from '../../components/EntryMeta.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { reloadOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { resolve } from '$app/paths';

	/**
	 * The general cheat sheets: notes for every interview rather than one
	 * application ("Intro talk", "Strengths and weaknesses", a pitch).
	 *
	 * This was Interview Prep, under Applying, with the stories beside them. The
	 * stories moved to the profile first, under the role or project each is
	 * about, and the sheets followed to the tab next to them, since both are the
	 * applicant's own material rather than one application's
	 * (planning/STORIES-ON-THE-PROFILE.md in sjs-ops). The old address
	 * redirects here.
	 */
	let { data }: { data: PageData } = $props();

	let cheatsheets = $derived(data.cheatsheets);

	// One error line for every flow on this page: add, delete and reorder all
	// write it, and each clears it on the way in.
	let errorMessage = $state('');

	// Cheat sheets are authored in the conversational editor (manual content and
	// AI in one place). Adding creates a placeholder row and opens it.
	let creatingSheet = $state(false);
	async function addCheatSheet() {
		if (creatingSheet) return;
		creatingSheet = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/cheat-sheets', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					profile_id: data.profileId,
					title: 'New cheat sheet',
					content: ''
				})
			});
			const result = await response.json();
			if (response.ok && result.sheet?.id) {
				await goto(
					resolve('/(app)/profile/(data)/cheat-sheets/[id]', {
						id: String(result.sheet.id)
					})
				);
			} else {
				errorMessage = result.message || result.error || "Couldn't start a cheat sheet";
			}
		} catch {
			errorMessage = "Couldn't start a cheat sheet";
		} finally {
			creatingSheet = false;
		}
	}

	let deleteId = $state<number | null>(null);
	async function deleteSheet() {
		if (deleteId === null) return;
		errorMessage = '';
		try {
			const response = await fetch('/api/cheat-sheets', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, id: deleteId })
			});
			if (!response.ok) {
				const err = await response.json();
				errorMessage = err.message || err.error || 'Failed to delete cheat sheet';
				return;
			}
			await refreshAll();
			deleteId = null;
		} catch {
			errorMessage = 'Failed to delete cheat sheet';
		}
	}

	// --- Reorder mode ---
	let reorderMode = $state(false);

	// The order being dragged is built from `data`.
	reloadOnAppliedChange(() => reorderMode);
	let reorderSaving = $state(false);
	interface DndItem {
		id: string;
		item: (typeof cheatsheets)[number];
		[key: string]: unknown;
	}
	let dndItems = $state<DndItem[]>([]);
	const flipDurationMs = 150;

	function startReorder() {
		dndItems = cheatsheets.map((item) => ({ id: String(item.id), item }));
		reorderMode = true;
	}

	function handleDndConsider(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	function handleDndFinalize(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	/**
	 * Save the dragged order.
	 *
	 * A failure has to leave reorder mode OPEN. `refreshAll` reloads the list
	 * from the server, so closing on a failed save replaces the arrangement the
	 * applicant just made with the stored one and says nothing. Staying open
	 * with the error line showing keeps their work on screen to retry. And
	 * `fetch` rejects only when the request never completed: a 403 or a 500
	 * resolves normally, so the status is checked.
	 */
	async function confirmReorder() {
		reorderSaving = true;
		errorMessage = '';
		const ids = dndItems.map((d) => parseInt(d.id)).filter((id) => !isNaN(id));
		try {
			const response = await fetch('/api/cheat-sheets', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, order: ids })
			});
			if (!response.ok) {
				const err = await response.json().catch(() => ({}));
				errorMessage =
					err.message || err.error || "Couldn't save the new order of your cheat sheets";
				return;
			}
			await refreshAll();
			reorderMode = false;
		} catch {
			errorMessage = "Couldn't save the new order of your cheat sheets";
		} finally {
			reorderSaving = false;
		}
	}

	function cancelReorder() {
		reorderMode = false;
		errorMessage = '';
	}
</script>

<svelte:head>
	<title>Cheat Sheets - Smart Job Seeker</title>
</svelte:head>

{#snippet addButton()}
	<button
		type="button"
		onclick={addCheatSheet}
		disabled={creatingSheet}
		aria-label="Add cheat sheet"
		class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] p-3 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60 sm:px-4 sm:py-2"
	>
		<FontAwesomeIcon icon={faPlus} class="h-5 w-5 sm:h-4 sm:w-4" />
		<span class="hidden sm:inline">Add cheat sheet</span>
	</button>
{/snippet}

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<div class="flex items-center gap-3">
			<FontAwesomeIcon icon={faStickyNote} class="h-7 w-7 text-[var(--dash-primary)]" />
			<h2 class="text-2xl font-bold text-[var(--dash-text)]">Cheat Sheets</h2>
		</div>
		{#if cheatsheets.length > 0}
			{@render addButton()}
		{/if}
	</div>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		Cheat sheets for every interview: your intro, strengths and weaknesses, your pitch. They are for
		you and never print on a resume or CV. A cheat sheet for one application goes on that
		application.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'interview-prep' })}
			class="text-[var(--dash-primary)] hover:underline"
		>
			Read the guide
		</a>.
	</p>

	{#if cheatsheets.length > 1 && !reorderMode}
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

	{#if errorMessage}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{errorMessage}</p>
		</div>
	{/if}

	{#if cheatsheets.length === 0}
		<div class="flex flex-col items-center gap-4">
			<EmptyState
				icon={faStickyNote}
				title="No cheat sheets yet"
				description="Write down what you want to have ready for every interview: how you introduce yourself, your strengths and weaknesses, why you are looking."
			/>
			{@render addButton()}
		</div>
	{:else if reorderMode}
		{#snippet reorderConfirmCancel()}
			<div class="flex items-center justify-end gap-2">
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
			use:dragHandleZone={{ items: dndItems, flipDurationMs, type: 'interview-items' }}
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
							<FontAwesomeIcon icon={faStickyNote} class="h-4 w-4 flex-shrink-0 text-purple-600" />
							<h3 class="truncate text-base font-semibold text-[var(--dash-text)]">
								{dndItem.item.title || 'Untitled'}
							</h3>
						</div>
					</Card>
				</div>
			{/each}
		</div>
		<div class="mt-2">
			{@render reorderConfirmCancel()}
		</div>
	{:else}
		<div class="space-y-3">
			{#each cheatsheets as sheet (sheet.id)}
				<ItemCard
					id={sheet.id}
					href={resolve('/(app)/profile/(data)/cheat-sheets/[id]', {
						id: String(sheet.id)
					})}
					icon={faStickyNote}
					iconColor="text-purple-600"
				>
					{#snippet title()}
						{sheet.title || 'Untitled'}
					{/snippet}

					{#snippet meta()}
						<EntryMeta counts={[]} missing={sheet.content ? null : 'Nothing written yet'} />
					{/snippet}

					{#snippet headerActions()}
						<button
							type="button"
							onclick={() => (deleteId = sheet.id)}
							class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
							aria-label="Delete cheat sheet"
						>
							<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
						</button>
					{/snippet}
				</ItemCard>
			{/each}
		</div>
	{/if}
</div>

<ConfirmModal
	isOpen={deleteId !== null}
	title="Delete cheat sheet"
	message="Are you sure you want to delete this cheat sheet? This action cannot be undone."
	onCancel={() => (deleteId = null)}
	onConfirm={deleteSheet}
/>
