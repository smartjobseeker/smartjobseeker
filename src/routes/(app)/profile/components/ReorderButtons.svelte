<script lang="ts">
	/*
	 * The "Sort by date" and "Reorder" buttons of a ReorderableList. The list
	 * renders them above itself by default; a page whose header has room puts
	 * them there instead (ReorderableList `toolbar={false}`), so they do not
	 * take a line of their own with nothing else on it.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowsUpDown, faCalendarDays, faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { refreshAll } from '$app/navigation';

	interface Props {
		/** Whether the list is currently date-sorted or manually ordered. */
		ordering: 'date' | 'manual';
		/** Starts reordering: the page sets the list's `reorderMode`. */
		onReorder: () => void;
		/** The page action that discards the manual order. */
		resetAction?: string;
		resetLabel?: string;
		resetTitle?: string;
		/** Icons only below `sm`, for a header that also holds other buttons. */
		compact?: boolean;
	}

	let {
		ordering,
		onReorder,
		resetAction = 'resetOrder',
		resetLabel = 'Sort by date',
		resetTitle = 'Discard the manual order and sort by date again',
		compact = false
	}: Props = $props();

	let resetting = $state(false);

	async function reset() {
		resetting = true;
		try {
			await fetch(`?/${resetAction}`, { method: 'POST', body: new FormData() });
			await refreshAll();
		} finally {
			resetting = false;
		}
	}

	let labelClass = $derived(compact ? 'hidden sm:inline' : '');

	const buttonClass =
		'inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)] disabled:opacity-70';
</script>

{#if ordering === 'manual'}
	<button
		type="button"
		onclick={reset}
		disabled={resetting}
		class={buttonClass}
		title={resetTitle}
		aria-label={resetLabel}
	>
		<FontAwesomeIcon
			icon={resetting ? faCircleNotch : faCalendarDays}
			spin={resetting}
			class="h-3 w-3"
		/>
		<span class={labelClass}>{resetLabel}</span>
	</button>
{/if}
<button type="button" onclick={onReorder} class={buttonClass} aria-label="Reorder">
	<FontAwesomeIcon icon={faArrowsUpDown} class="h-3 w-3" />
	<span class={labelClass}>Reorder</span>
</button>
