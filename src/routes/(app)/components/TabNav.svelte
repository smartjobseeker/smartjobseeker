<script lang="ts">
	/*
	 * Tab hrefs are supplied by whichever page builds the tab list.
	 * This component only renders what it is handed, so the rule has nothing
	 * to check.
	 */
	import type { Snippet } from 'svelte';
	import type { IconDefinition } from '@fortawesome/fontawesome-common-types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { setInTabPanel } from './card-context';
	import { splitEvenly } from './tab-rows';

	export type Tab = {
		label: string;
		href: string;
		icon?: IconDefinition;
		/** How many items the tab holds. Shown beside the label when above zero. */
		count?: number;
		/**
		 * What on the tab is waiting for you, in words. Shown as a dot beside the
		 * label, with these words as the tab's tooltip.
		 */
		attention?: string;
		/**
		 * Why this tab is a different kind from the rest, in a few words ("Not on
		 * your CV"), shown as its tooltip. Such tabs go last in the list: they
		 * stand a little apart from the others and look quieter (a dashed edge,
		 * greyer text), so the bar reads as one set and a few extras after it.
		 */
		apart?: string;
	};

	let {
		tabs,
		isActive,
		children,
		header,
		aside,
		inset = false,
		variant = 'tabs'
	}: {
		tabs: Tab[];
		isActive: (href: string) => boolean;
		children: Snippet;
		header?: Snippet;
		/**
		 * Something to keep at the bar's right end, beside the tabs rather than
		 * among them: a link that is not a tab. The tabs wrap to more rows in the
		 * room it leaves them.
		 */
		aside?: Snippet;
		inset?: boolean;
		/**
		 * `nested` for a tab bar inside a page that already has one: folder tabs
		 * that stack like the outer bar's, in the primary colour rather than the
		 * page's greys so the two never read as one navigation, opening onto
		 * the sections' surface. It takes no `aside`.
		 */
		variant?: 'tabs' | 'nested';
	} = $props();

	// A bar's variant is fixed where it is written; context is set once.
	setInTabPanel(untrack(() => variant) === 'nested');

	/** A nested bar: see `variant`. */
	const nested = untrack(() => variant) === 'nested';

	// The stacked folder tabs' colours. Rows overlap, so a tab's background
	// has to be opaque: the nested tint is the primary mixed into the
	// sections' surface rather than laid over it.
	const folder = nested
		? {
				active:
					'border-2 border-[color-mix(in_srgb,var(--dash-primary)_50%,var(--dash-card))] border-b-transparent bg-[var(--dash-card)] text-[var(--dash-primary)]',
				inactive:
					'border-x border-t border-[color-mix(in_srgb,var(--dash-primary)_35%,var(--dash-card))] border-b-transparent bg-[color-mix(in_srgb,var(--dash-primary)_12%,var(--dash-card))] text-[var(--dash-primary)] hover:bg-[color-mix(in_srgb,var(--dash-primary)_20%,var(--dash-card))]',
				apart:
					'border-x border-t border-dashed border-[color-mix(in_srgb,var(--dash-primary)_35%,var(--dash-card))] border-b-transparent bg-[var(--dash-card)] text-[var(--dash-text-secondary)] hover:bg-[color-mix(in_srgb,var(--dash-primary)_12%,var(--dash-card))]',
				line: 'border-[color-mix(in_srgb,var(--dash-primary)_50%,var(--dash-card))]'
			}
		: {
				active:
					'border-2 border-[var(--dash-border)] border-b-transparent bg-[var(--dash-bg)] text-[var(--dash-primary)]',
				inactive: `${untrack(() => inset) ? 'bg-[var(--dash-bg-inset)]' : 'bg-[var(--dash-bg)]'} border-x border-t border-[var(--dash-border)] border-b-transparent text-[var(--dash-text)] hover:bg-[var(--dash-card)]`,
				// A tab that stands apart (`Tab.apart`): a dashed edge and greyer text.
				apart: `${untrack(() => inset) ? 'bg-[var(--dash-bg-inset)]' : 'bg-[var(--dash-bg)]'} border-x border-t border-dashed border-[var(--dash-border)] border-b-transparent text-[var(--dash-text-secondary)] hover:bg-[var(--dash-card)] hover:text-[var(--dash-text)]`,
				line: 'border-[var(--dash-border)]'
			};

	// Folder tabs are kept tight and their rows close to the screen's edges,
	// so as many fit on a row as can. Their widths are measured at that size,
	// apart from the single-row underlined tabs, which are wider and only
	// decide whether one row is enough: measured as those, five nested tabs
	// came out one, two and two on a phone, and the profile's ten in rows of
	// two.
	const folderTab = 'gap-1 px-2.5';
	// From sm up a nested bar heads a box with rounded corners, and its tabs
	// start clear of the curve.
	const wide = new MediaQuery('min-width: 40rem');
	const rowInset = $derived(nested && wide.current ? 16 : 8);

	// --- Overflow detection via hidden measurement row ---
	let containerEl = $state<HTMLDivElement | null>(null);
	let measureEl = $state<HTMLDivElement | null>(null);
	let folderMeasureEl = $state<HTMLDivElement | null>(null);
	let heightProbe = $state<HTMLSpanElement | null>(null);
	let overflows = $state(false);
	let tabWidths = $state<number[]>([]);
	let rowH = $state(32);

	/** The space before the first tab that stands apart, in px (`ml-3`). */
	const APART_GAP = 12;
	/** The tab that opens the group standing apart, if there is one. */
	const firstApart = $derived(tabs.findIndex((t) => t.apart));
	/** A tab's tooltip: what waits on it, else why it stands apart. */
	const tooltip = (tab: Tab) => tab.attention ?? tab.apart;
	/** The gap before a tab, when it opens the group apart and is not first on its row. */
	const gapBefore = (tab: Tab, place: number) => place > 0 && tabs.indexOf(tab) === firstApart;

	function measure() {
		if (!containerEl || !measureEl || !folderMeasureEl) return;
		// A nested bar is folder tabs even on one row, so its own widths decide.
		overflows = nested
			? folderMeasureEl.scrollWidth > containerEl.clientWidth - 2 * rowInset
			: measureEl.scrollWidth > containerEl.clientWidth;
		// The folder tabs' widths, for splitting them into rows
		if (overflows) {
			// offsetWidth leaves out a margin, so the gap is added to its tab here.
			tabWidths = Array.from(
				folderMeasureEl.children,
				(el, i) => (el as HTMLElement).offsetWidth + (i === firstApart && i > 0 ? APART_GAP : 0)
			);
		}
		// Measure actual tab height from the height probe
		if (heightProbe) {
			rowH = heightProbe.offsetHeight;
		}
	}

	$effect(() => {
		if (!containerEl) return;
		const ro = new ResizeObserver(measure);
		ro.observe(containerEl);
		return () => ro.disconnect();
	});
	// A count in a label changes its width.
	$effect(() => {
		void tabs;
		measure();
	});

	// --- When overflowing, split tabs evenly across rows ---
	let rows = $derived.by(() => {
		// A nested bar is folder tabs even on one row: underlined tabs there
		// would be a third style on the page.
		if (nested && !overflows) return [tabs];
		if (!overflows || tabWidths.length === 0 || !containerEl) return null;
		// The rows' insets, and room for the 3px each upper row steps in by
		// (three rows' worth, which covers every bar here).
		const maxWidth = containerEl.clientWidth - 2 * rowInset - 9;
		const gap = -1; // -ml-px: borders overlap by 1px

		return reorderForActiveTab(
			splitEvenly(tabWidths, maxWidth, gap).map((row) => row.map((i) => tabs[i]))
		);
	});

	// Move the row containing the active tab to the bottom,
	// and reverse the remaining rows so they stack bottom-to-top
	function reorderForActiveTab(allRows: Tab[][]): Tab[][] {
		const activeHref = tabs.find((t) => isActive(t.href))?.href;
		if (activeHref && allRows.length > 1) {
			const activeRowIdx = allRows.findIndex((row) => row.some((t) => t.href === activeHref));
			if (activeRowIdx >= 0) {
				const [activeRow] = allRows.splice(activeRowIdx, 1);
				allRows.reverse();
				allRows.push(activeRow);
			}
		}
		return allRows;
	}
</script>

{#if inset}
	<div
		class="tabnav-inset -mx-4 -mt-5 bg-[var(--dash-bg-inset)]"
		class:pt-5={!header}
		class:thick-line={overflows}
	>
		{#if header}
			<div class="px-4 pt-5">
				{@render header()}
			</div>
		{/if}
		{@render tabBar()}
	</div>
	<div class="mt-6">
		{@render children()}
	</div>
{:else if variant === 'nested'}
	<!-- One element, so a parent's space-y cannot open a gap between the tabs
	     and the sections they head. Folder tabs in the primary colour; on a
	     phone they open straight onto the sections' surface (see the style
	     below). -->
	<div>
		<div class="max-sm:-mx-4">
			{@render tabRows()}
		</div>
		<div class="tab-panel sm:-mt-2">
			{@render children()}
		</div>
	</div>
{:else}
	{@render tabBar()}
	<div class="mt-6">
		{@render children()}
	</div>
{/if}

<!-- In the measuring row too, so their width is part of the overflow sum. -->
{#snippet badges(tab: Tab, active: boolean)}
	{#if tab.count}
		<span
			class="rounded-full px-2 py-0.5 text-xs tabular-nums {active
				? 'bg-[var(--dash-primary)]/15 text-[var(--dash-primary)]'
				: 'bg-[var(--dash-border)]/60 text-[var(--dash-text-secondary)]'}"
		>
			{tab.count}
		</span>
	{/if}
	<!-- Hidden from screen readers because the link's title already says it. -->
	{#if tab.attention}
		<span class="h-2 w-2 flex-shrink-0 rounded-full bg-[var(--dash-primary)]" aria-hidden="true"
		></span>
	{/if}
{/snippet}

<!-- With an aside the tabs measure the room left beside it, so they wrap
     before they would run under it. Its own line continues the tabs' one.
     On a phone it goes on a line of its own above them instead: beside
     folder tabs it took a column out of every row and floated halfway up
     the stack, a lone icon. -->
{#snippet tabBar()}
	{#if aside}
		<div class="-mt-3 mb-1 flex justify-end px-1 sm:hidden">
			{@render aside()}
		</div>
		<div class="flex items-end">
			<div class="min-w-0 flex-1">
				{@render tabRows()}
			</div>
			<div
				class="flex shrink-0 items-center self-stretch border-[var(--dash-border)] pl-2 max-sm:hidden"
				class:border-b={!overflows}
				class:border-b-2={overflows}
			>
				{@render aside()}
			</div>
		</div>
	{:else}
		{@render tabRows()}
	{/if}
{/snippet}

{#snippet tabRows()}
	<div bind:this={containerEl} class="relative">
		<div
			bind:this={measureEl}
			class="invisible absolute flex h-0 overflow-hidden"
			aria-hidden="true"
		>
			{#each tabs as tab, i (i)}
				<span
					class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap"
					class:ml-3={gapBefore(tab, i)}
				>
					{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-4 w-4" />{/if}
					{tab.label}
					{@render badges(tab, false)}
				</span>
			{/each}
		</div>
		<div
			bind:this={folderMeasureEl}
			class="invisible absolute flex h-0 overflow-hidden"
			aria-hidden="true"
		>
			{#each tabs as tab, i (i)}
				<span class="flex items-center border-x {folderTab} text-sm font-medium whitespace-nowrap">
					{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-3.5 w-3.5" />{/if}
					{tab.label}
					{@render badges(tab, false)}
				</span>
			{/each}
		</div>
		<!-- Height probe — matches multi-row tab styling to measure actual row height -->
		<span
			bind:this={heightProbe}
			class="pointer-events-none invisible absolute flex items-center gap-1.5 rounded-t-lg border-x border-t border-transparent px-3 text-sm font-medium whitespace-nowrap"
			style="padding-top: 6px; padding-bottom: 6px;"
			aria-hidden="true"
		>
			X
		</span>

		{#if !overflows && !nested}
			<!-- Single row: standard underline tabs -->
			<div class="flex border-b border-[var(--dash-border)]">
				{#each tabs as tab, i (i)}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={tab.href}
						title={tooltip(tab)}
						class="
            -mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors
            {gapBefore(tab, i) ? 'ml-3' : ''}
            {isActive(tab.href)
							? 'border-[var(--dash-primary)] text-[var(--dash-primary)]'
							: tab.apart
								? 'border-transparent text-[var(--dash-text-secondary)] hover:border-dashed hover:border-[var(--dash-border)] hover:text-[var(--dash-text)]'
								: 'border-transparent text-[var(--dash-text-secondary)] hover:border-[var(--dash-border)] hover:text-[var(--dash-text)]'}
          "
					>
						{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-4 w-4" />{/if}
						{tab.label}
						{@render badges(tab, isActive(tab.href))}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/each}
			</div>
		{:else if rows}
			<!-- Multi-row: tabs stretch down to bottom border, lower rows overlap upper -->
			{@const rowCount = rows.length}
			<div class="relative">
				{#each rows as row, rowIdx (rowIdx)}
					{@const rowsBelow = rowCount - 1 - rowIdx}
					{@const isBottomRow = rowsBelow === 0}
					<div
						class="flex items-start"
						style="margin-bottom: {isBottomRow
							? 0
							: -rowsBelow * rowH}px; padding-right: {rowInset}px; padding-left: {rowInset +
							rowsBelow * 3}px;"
					>
						<!-- Keyed by the tab, not its place: rows are rebuilt when the open tab
						     moves or the bar is measured, and an icon keyed by place stayed with
						     the place, so a tab came to show another tab's icon. -->
						{#each row as tab, tabIdx (tab.href)}
							{@const active = isActive(tab.href)}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={tab.href}
								title={tooltip(tab)}
								class="
                relative flex items-center {folderTab} rounded-t-lg text-sm font-medium whitespace-nowrap transition-colors
                {gapBefore(tab, tabIdx) ? 'ml-3' : tabIdx > 0 ? '-ml-px' : ''}
                {active ? 'mb-[-2px]' : ''}
                {active ? folder.active : tab.apart ? folder.apart : folder.inactive}
              "
								style="z-index: {active
									? rowCount + 2
									: rowIdx + 1}; padding-top: 6px; padding-bottom: {rowsBelow * rowH +
									(active ? 5 : 6)}px;"
							>
								{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-3.5 w-3.5" />{/if}
								{tab.label}
								{@render badges(tab, active)}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/each}
					</div>
				{/each}
				<!-- A nested bar's line is the top of the box below it from sm up:
				     rounded, its sides running down into the box's, which is
				     pulled up under it. -->
				<div
					class="relative {folder.line} {nested
						? 'border-b-2 sm:h-2 sm:rounded-t-lg sm:border-x-2 sm:border-t-2 sm:border-b-0 sm:bg-[var(--dash-card)]'
						: 'border-b-2'}"
					style="z-index: {rowCount};"
				></div>
			</div>
		{/if}
	</div>
{/snippet}

<style>
	.tabnav-inset {
		position: relative;
	}
	.tabnav-inset::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		/* Extend full width beyond the max-w-5xl container */
		left: calc(-50vw + 50%);
		right: calc(-50vw + 50%);
		background: inherit;
		/*
		 * The tab bar's own line ends with the content. Drawn again here, on the
		 * same pixels, so it runs to the window's edges like the background.
		 * Multi-row tabs draw a 2px line, a single row 1px.
		 */
		border-bottom: 1px solid var(--dash-border);
		z-index: 0;
	}
	/*
	 * The panel is one box under the tabs, their line its top: the sections
	 * touch, divided by the top line each one draws. From sm up it has the
	 * line's sides and rounded corners, the top ones drawn by the line. On a
	 * phone it is the sections' colour
	 * out to the screen's edges and down to its bottom, whatever the tab
	 * holds: sides a few pixels from the screen's edges only looked cramped.
	 * That is painted as a shadow, which reaches the bottom without adding
	 * anything to scroll to: offset down by its own spread, so it extends
	 * sideways and downwards and never over the header above.
	 */
	.tab-panel {
		background: var(--dash-card);
	}
	.tab-panel :global(.tab-section:has(+ .tab-section)) {
		margin-block-end: 0;
	}
	/* The tabs' own line is the first section's top. */
	.tab-panel > :global(.tab-section:first-child),
	.tab-panel > :global(:first-child > .tab-section:first-child) {
		border-top-width: 0;
	}
	@media (width >= 40rem) {
		.tab-panel {
			border: 2px solid color-mix(in srgb, var(--dash-primary) 50%, var(--dash-card));
			border-top: 0;
			/* Top corners too: it is pulled up under the line's rounded ones,
			   and square, they showed outside the curve. */
			border-radius: 0.5rem;
		}
		/* The last section's corners stay inside the box's. */
		.tab-panel > :global(.tab-section:last-child),
		.tab-panel > :global(:last-child > .tab-section:last-child) {
			border-radius: 0 0 calc(0.5rem - 2px) calc(0.5rem - 2px);
		}
	}
	@media (width < 40rem) {
		.tab-panel {
			box-shadow: 0 100vmax 0 100vmax var(--dash-card);
		}
	}
	.tabnav-inset.thick-line::before {
		border-bottom-width: 2px;
	}
	.tabnav-inset > :global(*) {
		position: relative;
		z-index: 1;
	}
</style>
