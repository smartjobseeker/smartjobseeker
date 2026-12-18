<script lang="ts" generics="T extends { id: number }">
	import type { Snippet } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faGripVertical } from '@fortawesome/free-solid-svg-icons';
	import { dragHandle, dragHandleZone } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import { refreshAll } from '$app/navigation';
	import Card from '../../components/Card.svelte';
	import ReorderButtons from './ReorderButtons.svelte';

	interface Props {
		/** Current items in their stored display order. */
		items: T[];
		/** Whether the list is currently date-sorted or manually ordered. */
		ordering: 'date' | 'manual';
		/** dndzone type — must be unique per list on a page. */
		type: string;
		/** Used in the "Reorder {label}" caption, e.g. "Projects". */
		label: string;
		/** Bound out so the page can hide its normal list while reordering. */
		reorderMode?: boolean;
		/** Hide the toolbar (e.g. while an add form is open). */
		disabled?: boolean;
		/**
		 * Render the Sort and Reorder buttons above the list. A page that puts
		 * them in its SectionHeader instead passes false and renders
		 * ReorderButtons there, setting `reorderMode` from its `onReorder`.
		 */
		toolbar?: boolean;
		/**
		 * What an item is called in the order posted to `?/reorder`. Its id by
		 * default, which the profile sections read as a number; a list drawn from
		 * two tables, where two items can share an id, names them itself.
		 */
		itemKey?: (item: T) => string;
		/** Renders the label for a single item inside a reorder row. */
		row: Snippet<[T]>;
		/** The page actions it posts to, for a page with more than one list. */
		actions?: { reorder: string; reset: string };
		/** The reset button, for a list whose automatic order is not by date. */
		resetLabel?: string;
		resetTitle?: string;
	}

	let {
		items,
		ordering,
		type,
		label,
		reorderMode = $bindable(false),
		disabled = false,
		toolbar = true,
		itemKey = (item: T) => String(item.id),
		row,
		actions = { reorder: 'reorder', reset: 'resetOrder' },
		resetLabel = 'Sort by date',
		resetTitle = 'Discard the manual order and sort by date again'
	}: Props = $props();

	interface DndItem {
		id: string;
		item: T;
		[key: string]: unknown;
	}

	// Built from `items` each time reordering starts, wherever it is started
	// from (the buttons may sit in the page header); dragging writes over it.
	let dndItems = $derived<DndItem[]>(
		reorderMode ? items.map((item) => ({ id: itemKey(item), item })) : []
	);
	let reorderSaving = $state(false);
	const flipDurationMs = 150;

	let canReorder = $derived(items.length > 1);

	function handleConsider(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	function handleFinalize(e: CustomEvent<{ items: DndItem[] }>) {
		dndItems = e.detail.items;
	}

	async function confirmReorder() {
		reorderSaving = true;
		const formData = new FormData();
		formData.append('order', JSON.stringify(dndItems.map((d) => d.id)));
		try {
			await fetch(`?/${actions.reorder}`, { method: 'POST', body: formData });
			await refreshAll();
		} finally {
			reorderSaving = false;
			reorderMode = false;
		}
	}

	function cancelReorder() {
		reorderMode = false;
	}
</script>

{#if reorderMode}
	{#snippet confirmCancel()}
		<div class="flex items-center justify-end gap-2">
			<span class="text-xs text-[var(--dash-text-muted)]">Reorder {label}</span>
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

	{@render confirmCancel()}
	<div
		class="mt-2 space-y-2"
		use:dragHandleZone={{ items: dndItems, flipDurationMs, type }}
		onconsider={handleConsider}
		onfinalize={handleFinalize}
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
						{@render row(dndItem.item)}
					</div>
				</Card>
			</div>
		{/each}
	</div>
	<div class="mt-2">
		{@render confirmCancel()}
	</div>
{:else if toolbar && canReorder && !disabled}
	<div class="flex justify-end gap-2">
		<ReorderButtons
			{ordering}
			onReorder={() => (reorderMode = true)}
			resetAction={actions.reset}
			{resetLabel}
			{resetTitle}
		/>
	</div>
{/if}
