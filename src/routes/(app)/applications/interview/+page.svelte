<script lang="ts">
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowsUpDown,
		faBook,
		faCircleNotch,
		faGripVertical,
		faLayerGroup,
		faPlus,
		faStickyNote,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import { dragHandleZone, dragHandle } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import Card from '../../components/Card.svelte';
	import EmptyState from '../../profile/components/EmptyState.svelte';
	import ItemCard from '../../profile/components/ItemCard.svelte';
	import EntryMeta from '../../profile/components/EntryMeta.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';
	import FilterTabs from '../../components/FilterTabs.svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';

	let { data }: { data: PageData } = $props();

	let cheatsheets = $derived(data.cheatsheets);
	let stories = $derived(data.stories);

	// Filter state
	let currentType = $state('all');
	const typeFilters = [
		{ value: 'all', label: 'All', icon: faLayerGroup },
		{ value: 'cheatsheets', label: 'Interview Cheat Sheets', icon: faStickyNote },
		{ value: 'stories', label: 'Project Stories', icon: faBook }
	];

	// Shared state
	let showAddMenu = $state(false);

	// Delete state
	let deleteKey = $state<string | null>(null);
	let deleteType = $state<'cheatsheet' | 'story'>('cheatsheet');

	// One error line for every flow on this page: add, delete and reorder all
	// write it, and each clears it on the way in.
	//
	// It used to be gated on a second `addSaveState === 'error'` flag that only
	// the add flows set, and that a timer cleared after two seconds — so a
	// delete that failed wrote a message nothing rendered, and an add that
	// failed showed one for two seconds. The flag had no other reader; whether a
	// create is in flight is `creatingSheet` / `creatingStory`.
	let errorMessage = $state('');

	const categories = [
		{ value: 'leadership', label: 'Leadership' },
		{ value: 'problem_solving', label: 'Problem Solving' },
		{ value: 'teamwork', label: 'Teamwork' },
		{ value: 'technical', label: 'Technical Challenge' },
		{ value: 'conflict', label: 'Conflict Resolution' },
		{ value: 'innovation', label: 'Innovation' },
		{ value: 'failure', label: 'Learning from Failure' },
		{ value: 'achievement', label: 'Achievement' }
	];

	// Combined filtered list
	type CheatSheetItem = (typeof cheatsheets)[0] & { itemType: 'cheatsheet'; key: string };
	type StoryItem = (typeof stories)[0] & { itemType: 'story'; key: string };
	type Item = CheatSheetItem | StoryItem;

	let filteredItems = $derived.by(() => {
		const sheets: Item[] = cheatsheets.map((s) => ({
			...s,
			itemType: 'cheatsheet' as const,
			key: `cs-${s.id}`
		}));
		const storyItems: Item[] = stories.map((s) => ({
			...s,
			itemType: 'story' as const,
			key: `st-${s.id}`
		}));

		if (currentType === 'cheatsheets') return sheets;
		if (currentType === 'stories') return storyItems;
		return [...sheets, ...storyItems];
	});

	let hasAnyItems = $derived(cheatsheets.length > 0 || stories.length > 0);

	// --- Cheat sheet CRUD ---
	// Cheat sheets are authored in the unified conversational editor (manual
	// content + AI in one place). Adding creates a placeholder row and opens it.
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
					resolve('/(app)/applications/interview/cheatsheets/[id]', {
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

	async function deleteSheet(id: number) {
		errorMessage = '';
		try {
			const response = await fetch('/api/cheat-sheets', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, id })
			});
			if (!response.ok) {
				const err = await response.json();
				errorMessage = err.message || err.error || 'Failed to delete cheat sheet';
				return;
			}
			await refreshAll();
			deleteKey = null;
		} catch {
			errorMessage = 'Failed to delete cheat sheet';
		}
	}

	// --- Story CRUD ---
	// Stories are authored in the unified editor (manual STAR fields + AI in one
	// place). Adding creates a placeholder row and opens it; editing opens it too.
	let creatingStory = $state(false);
	async function addStory() {
		if (creatingStory) return;
		creatingStory = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/interview-stories', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, title: 'New story' })
			});
			const result = await response.json();
			if (response.ok && result.story?.id) {
				await goto(
					resolve('/(app)/applications/interview/stories/[id]', {
						id: String(result.story.id)
					})
				);
			} else {
				errorMessage = result.message || result.error || "Couldn't start a story";
			}
		} catch {
			errorMessage = "Couldn't start a story";
		} finally {
			creatingStory = false;
		}
	}

	async function deleteStory(id: number) {
		errorMessage = '';
		try {
			const response = await fetch('/api/interview-stories', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, id })
			});
			if (!response.ok) {
				const err = await response.json();
				errorMessage = err.message || err.error || 'Failed to delete story';
				return;
			}
			await refreshAll();
			deleteKey = null;
		} catch {
			errorMessage = 'Failed to delete story';
		}
	}

	// Shared helpers
	function handleDelete() {
		if (!deleteKey) return;
		if (deleteType === 'cheatsheet') {
			const id = parseInt(deleteKey.replace('cs-', ''));
			deleteSheet(id);
		} else {
			const id = parseInt(deleteKey.replace('st-', ''));
			deleteStory(id);
		}
	}

	function getCategoryLabel(value: string | null): string {
		if (!value) return '';
		const category = categories.find((c) => c.value === value);
		return category?.label || value;
	}

	// --- Reorder mode ---
	let reorderMode = $state(false);
	let reorderSaving = $state(false);
	interface DndItem {
		id: string;
		item: Item;
		[key: string]: unknown;
	}
	let dndItems = $state<DndItem[]>([]);
	const flipDurationMs = 150;

	// Determine the effective reorder type: when only one type exists, use it
	// even if the filter is on "all" (since filter tabs are hidden in that case)
	let reorderType = $derived.by(() => {
		if (currentType !== 'all') return currentType;
		const hasSheets = cheatsheets.length > 0;
		const hasStories = stories.length > 0;
		if (hasSheets && !hasStories) return 'cheatsheets';
		if (hasStories && !hasSheets) return 'stories';
		return 'all';
	});

	let canReorder = $derived(
		(reorderType === 'cheatsheets' && cheatsheets.length > 1) ||
			(reorderType === 'stories' && stories.length > 1)
	);

	function startReorder() {
		// Use the resolved type so reorder works when only one type exists
		const items =
			reorderType === 'cheatsheets'
				? cheatsheets.map((s) => ({ ...s, itemType: 'cheatsheet' as const, key: `cs-${s.id}` }))
				: stories.map((s) => ({ ...s, itemType: 'story' as const, key: `st-${s.id}` }));
		dndItems = items.map((item) => ({
			id: String(item.id),
			item
		}));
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
	 * applicant just made with the stored one and says nothing — the order
	 * silently reverts and the drag has to be done again from memory. Staying
	 * open with the error line showing keeps their work on screen to retry.
	 *
	 * The old version could not tell the two apart at all: it awaited `fetch`
	 * inside a `try` that swallowed everything, and `fetch` rejects only when
	 * the request never completed. A 403 or a 500 resolves normally, so every
	 * rejected reorder took the success path.
	 */
	async function confirmReorder() {
		reorderSaving = true;
		errorMessage = '';
		const ids = dndItems.map((d) => parseInt(d.id)).filter((id) => !isNaN(id));
		const endpoint = reorderType === 'cheatsheets' ? '/api/cheat-sheets' : '/api/interview-stories';
		const label = reorderType === 'cheatsheets' ? 'cheat sheets' : 'stories';
		try {
			const response = await fetch(endpoint, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, order: ids })
			});
			if (!response.ok) {
				const err = await response.json().catch(() => ({}));
				errorMessage = err.message || err.error || `Couldn't save the new order of your ${label}`;
				return;
			}
			await refreshAll();
			reorderMode = false;
		} catch {
			errorMessage = `Couldn't save the new order of your ${label}`;
		} finally {
			reorderSaving = false;
		}
	}

	function cancelReorder() {
		reorderMode = false;
		errorMessage = '';
	}

	function handleClickOutside(e: MouseEvent) {
		const target = e.target as HTMLElement;
		if (!target.closest('[data-add-menu]')) {
			showAddMenu = false;
		}
	}
</script>

<svelte:window onclick={handleClickOutside} />

<svelte:head>
	<title>Interview Prep - Smart Job Seeker</title>
</svelte:head>

<!-- Shared Add menu (header + empty state); the [data-add-menu] wrapper keeps
     handleClickOutside from closing the menu on the same click that opens it -->
{#snippet addMenu()}
	<div class="relative" data-add-menu>
		<button
			type="button"
			onclick={() => (showAddMenu = !showAddMenu)}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] p-3 text-white transition-colors hover:bg-[var(--dash-primary-hover)] sm:px-4 sm:py-2"
		>
			<FontAwesomeIcon icon={faPlus} class="h-5 w-5 sm:h-4 sm:w-4" />
			<span class="hidden sm:inline">Add</span>
		</button>
		{#if showAddMenu}
			<div
				class="absolute top-full right-0 z-20 mt-1 min-w-[220px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
			>
				<button
					type="button"
					onclick={() => {
						showAddMenu = false;
						addStory();
					}}
					class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={faBook} class="h-3.5 w-3.5 opacity-50" />
					Project Story
				</button>
				<button
					type="button"
					onclick={() => {
						showAddMenu = false;
						addCheatSheet();
					}}
					class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={faStickyNote} class="h-3.5 w-3.5 opacity-50" />
					Interview Cheat Sheet
				</button>
			</div>
		{/if}
	</div>
{/snippet}

<div class="space-y-6">
	<!-- Header with title and add button -->
	<div class="flex items-center justify-between gap-3">
		<div class="flex items-center gap-3">
			<FontAwesomeIcon icon={faBook} class="h-7 w-7 text-[var(--dash-primary)]" />
			<h2 class="text-2xl font-bold text-[var(--dash-text)]">Interview Prep</h2>
		</div>
		{#if hasAnyItems}
			{@render addMenu()}
		{/if}
	</div>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		Stories and cheat sheets belong to your profile, so they are ready for every interview, not just
		this one.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'interview-prep' })}
			class="text-[var(--dash-primary)] hover:underline"
		>
			Read the guide
		</a>.
	</p>

	<!-- Filter tabs -->
	{#if cheatsheets.length > 0 && stories.length > 0}
		<FilterTabs
			filters={typeFilters}
			value={currentType}
			onchange={(v) => {
				currentType = v;
				if (reorderMode) cancelReorder();
			}}
		/>
	{/if}

	{#if canReorder && !reorderMode}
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

	<!-- Items List -->
	{#if !hasAnyItems}
		<div class="flex flex-col items-center gap-4">
			<EmptyState
				icon={faBook}
				title="No interview prep materials yet"
				description="Create cheat sheets for quick reference or project stories using the STAR method to prepare for behavioral interview questions."
			/>
			{@render addMenu()}
		</div>
	{:else if reorderMode}
		<!-- Reorder Mode -->
		{#snippet reorderConfirmCancel()}
			<div class="flex items-center justify-end gap-2">
				<span class="text-xs text-[var(--dash-text-muted)]">
					Reorder {reorderType === 'cheatsheets' ? 'Interview Cheat Sheets' : 'Stories'}
				</span>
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
							<FontAwesomeIcon
								icon={dndItem.item.itemType === 'cheatsheet' ? faStickyNote : faBook}
								class="h-4 w-4 {dndItem.item.itemType === 'cheatsheet'
									? 'text-purple-600'
									: 'text-blue-600'} flex-shrink-0"
							/>
							<h3 class="truncate text-base font-semibold text-[var(--dash-text)]">
								{dndItem.item.title || 'Untitled'}
							</h3>
							<span class="flex-shrink-0 text-xs text-[var(--dash-text-muted)]">
								{dndItem.item.itemType === 'cheatsheet' ? 'Interview Cheat Sheet' : 'Story'}
							</span>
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
			{#each filteredItems as item (item.key)}
				{#if item.itemType === 'cheatsheet'}
					{@const sheet = item}
					<ItemCard
						id={sheet.id}
						href={resolve('/(app)/applications/interview/cheatsheets/[id]', {
							id: String(sheet.id)
						})}
						icon={faStickyNote}
						iconColor="text-purple-600"
					>
						{#snippet title()}
							{sheet.title || 'Untitled'}
						{/snippet}

						{#snippet subtitle()}
							<span class="text-xs text-[var(--dash-text-muted)]">Interview Cheat Sheet</span>
						{/snippet}

						{#snippet meta()}
							<EntryMeta counts={[]} missing={sheet.content ? null : 'Nothing written yet'} />
						{/snippet}

						{#snippet headerActions()}
							<button
								type="button"
								onclick={() => {
									deleteKey = item.key;
									deleteType = 'cheatsheet';
								}}
								class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
								aria-label="Delete cheat sheet"
							>
								<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
							</button>
						{/snippet}
					</ItemCard>
				{:else}
					{@const story = item}
					<ItemCard
						id={story.id}
						href={resolve('/(app)/applications/interview/stories/[id]', { id: String(story.id) })}
						icon={faBook}
						iconColor="text-blue-600"
					>
						{#snippet title()}
							{story.title || 'Untitled Story'}
						{/snippet}

						{#snippet subtitle()}
							<span class="text-xs text-[var(--dash-text-muted)]">Project Story</span>
							{#if story.category}
								<span
									class="rounded-full bg-[var(--dash-info-light)] px-2 py-0.5 text-xs font-medium text-[var(--dash-info)]"
								>
									{getCategoryLabel(story.category)}
								</span>
							{/if}
						{/snippet}

						{#snippet meta()}
							<EntryMeta
								counts={[]}
								missing={story.situation ||
								story.task ||
								story.action ||
								story.result ||
								story.reflection
									? null
									: 'Nothing written yet'}
							/>
						{/snippet}

						{#snippet headerActions()}
							<button
								type="button"
								onclick={() => {
									deleteKey = item.key;
									deleteType = 'story';
								}}
								class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
								aria-label="Delete story"
							>
								<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
							</button>
						{/snippet}
					</ItemCard>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<!-- Delete Confirmation Modal -->
<ConfirmModal
	isOpen={deleteKey !== null}
	title={deleteType === 'cheatsheet' ? 'Delete Interview Cheat Sheet' : 'Delete Story'}
	message={deleteType === 'cheatsheet'
		? 'Are you sure you want to delete this interview cheat sheet? This action cannot be undone.'
		: 'Are you sure you want to delete this project story? This action cannot be undone.'}
	onCancel={() => (deleteKey = null)}
	onConfirm={handleDelete}
/>
