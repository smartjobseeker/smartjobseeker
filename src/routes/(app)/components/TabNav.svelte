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
	import { setCardsFlushOnMobile } from './card-context';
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
		 * `pills` for a tab bar inside a page that already has one, so the two
		 * never read as one navigation: a segmented control from sm up, and on a
		 * phone a strip of underlined tabs on the sections' surface, in even rows
		 * when they do not fit on one. Never the outer bar's folder tabs.
		 */
		variant?: 'tabs' | 'pills';
	} = $props();

	// A bar's variant is fixed where it is written; context is set once.
	setCardsFlushOnMobile(untrack(() => variant) === 'pills');

	// --- Pills: rows of them when they do not fit on one ---
	//
	// Measured like the folder tabs below: a hidden row of the same pills gives
	// their widths, and the bar's width gives the room. Until that has run (the
	// server, the first frame) the one row wraps by itself.
	const PILL_GAP = 4; // gap-1
	/** A pill's shape, shared by the hidden row that measures them. */
	const pillClass =
		'flex shrink-0 items-center gap-2 px-3 py-1.5 text-sm font-medium whitespace-nowrap';
	let pillBarEl = $state<HTMLDivElement | null>(null);
	let pillNavEl = $state<HTMLElement | null>(null);
	let pillMeasureEl = $state<HTMLDivElement | null>(null);
	let pillWidths = $state<number[]>([]);
	let pillRoom = $state(0);

	function measurePills() {
		if (!pillBarEl || !pillNavEl || !pillMeasureEl) return;
		const nav = getComputedStyle(pillNavEl);
		pillRoom = pillBarEl.clientWidth - parseFloat(nav.paddingLeft) - parseFloat(nav.paddingRight);
		pillWidths = Array.from(pillMeasureEl.children, (el) => (el as HTMLElement).offsetWidth);
	}

	$effect(() => {
		if (!pillBarEl) return;
		const ro = new ResizeObserver(measurePills);
		ro.observe(pillBarEl);
		return () => ro.disconnect();
	});
	// A count in a label changes its width.
	$effect(() => {
		void tabs;
		measurePills();
	});

	let pillRows = $derived.by(() => {
		if (pillWidths.length !== tabs.length || pillRoom <= 0) return null;
		const rows = splitEvenly(pillWidths, pillRoom, PILL_GAP);
		if (rows.length < 2) return null;
		// The open tab's row goes last, onto the sections it switches between,
		// as the folder tabs do. The others keep their order.
		const open = rows.findIndex((row) => row.some((i) => isActive(tabs[i].href)));
		return open < 0 ? rows : [...rows.filter((_, r) => r !== open), rows[open]];
	});

	// --- Overflow detection via hidden measurement row ---
	let containerEl = $state<HTMLDivElement | null>(null);
	let measureEl = $state<HTMLDivElement | null>(null);
	let heightProbe = $state<HTMLSpanElement | null>(null);
	let overflows = $state(false);
	let tabWidths = $state<number[]>([]);
	let rowH = $state(32);

	function measure() {
		if (!containerEl || !measureEl) return;
		overflows = measureEl.scrollWidth > containerEl.clientWidth;
		// Measure individual tab widths for row splitting
		if (overflows) {
			const spans = measureEl.children;
			tabWidths = Array.from(spans, (el) => (el as HTMLElement).offsetWidth);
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

	// --- When overflowing, split tabs evenly across rows ---
	let rows = $derived.by(() => {
		if (!overflows || tabWidths.length === 0 || !containerEl) return null;
		// Subtract px-4 (1rem each side = 32px) used by the multi-row wrapper
		const maxWidth = containerEl.clientWidth - 32;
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
{:else if variant === 'pills'}
	<!-- One element, so a parent's space-y cannot open a gap between the strip
	     and the sections it heads. On a phone the strip sits on the first
	     section, on the same surface (see the style below). -->
	<div>
		{@render pillBar()}
		<div class="tab-panel mt-6 max-sm:mt-0">
			{@render children()}
		</div>
	</div>
{:else}
	{@render tabBar()}
	<div class="mt-6">
		{@render children()}
	</div>
{/if}

<!-- From sm up, a segmented control on a tinted track. On a phone, underlined
     tabs across the screen on the sections' own surface, so they read as the
     head of what is below them, and as tabs: the open one underlined where it
     meets its section. Tabs that do not fit go onto more rows, split evenly,
     each stretched across the strip with a line between rows: all of them in
     sight, never a scroll. Underlines and lines, not boxes, so they never read
     as more of the profile's folder tabs above. -->
{#snippet pillBar()}
	<div
		bind:this={pillBarEl}
		class="relative flex flex-wrap items-center gap-2 max-sm:-mx-4 max-sm:border-t max-sm:border-[var(--dash-border)] max-sm:bg-[var(--dash-card)]"
	>
		<div
			bind:this={pillMeasureEl}
			class="invisible absolute flex h-0 overflow-hidden"
			aria-hidden="true"
		>
			{#each tabs as tab, i (i)}
				<span class={pillClass}>
					{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-3.5 w-3.5" />{/if}
					{tab.label}
					{@render badges(tab, false)}
				</span>
			{/each}
		</div>
		<nav
			bind:this={pillNavEl}
			class="flex flex-col gap-1 p-1 max-sm:flex-1 max-sm:gap-0 max-sm:p-0 sm:rounded-lg sm:bg-[var(--dash-bg-inset)]"
		>
			{#if pillRows}
				{#each pillRows as row, r (r)}
					<div
						class="flex gap-1 max-sm:gap-0 max-sm:border-b max-sm:border-[var(--dash-border)] max-sm:last:border-b-0"
					>
						{#each row as i (i)}
							{@render pill(tabs[i], true)}
						{/each}
					</div>
				{/each}
			{:else}
				<div class="flex flex-wrap gap-1 max-sm:gap-0">
					{#each tabs as tab, i (i)}
						{@render pill(tab, false)}
					{/each}
				</div>
			{/if}
		</nav>
		{#if aside}
			<div class="ml-auto flex items-center">{@render aside()}</div>
		{/if}
	</div>
{/snippet}

<!-- A tab on one of several rows stretches with the others on it; a single
     row stretches across a phone's screen, and keeps its own width above
     that. -->
{#snippet pill(tab: Tab, stretch: boolean)}
	{@const active = isActive(tab.href)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		href={tab.href}
		title={tab.attention}
		aria-current={active ? 'page' : undefined}
		class="{pillClass} justify-center transition-colors max-sm:py-2.5 sm:rounded-md {stretch
			? 'flex-1'
			: 'max-sm:flex-1'} {active
			? 'text-[var(--dash-primary)] max-sm:shadow-[inset_0_-2px_0_var(--dash-primary)] sm:bg-[var(--dash-card)] sm:shadow-sm'
			: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)] sm:hover:bg-[var(--dash-card)]/60'}"
	>
		{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-3.5 w-3.5" />{/if}
		{tab.label}
		{@render badges(tab, active)}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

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
     before they would run under it. Its own line continues the tabs' one. -->
{#snippet tabBar()}
	{#if aside}
		<div class="flex items-end">
			<div class="min-w-0 flex-1">
				{@render tabRows()}
			</div>
			<div
				class="flex shrink-0 items-center self-stretch border-[var(--dash-border)] pl-2"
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
				<span class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap">
					{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-4 w-4" />{/if}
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

		{#if !overflows}
			<!-- Single row: standard underline tabs -->
			<div class="flex border-b border-[var(--dash-border)]">
				{#each tabs as tab, i (i)}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={tab.href}
						title={tab.attention}
						class="
            -mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors
            {isActive(tab.href)
							? 'border-[var(--dash-primary)] text-[var(--dash-primary)]'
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
						class="flex items-start px-4"
						style="margin-bottom: {isBottomRow ? 0 : -rowsBelow * rowH}px; padding-left: {16 +
							rowsBelow * 3}px;"
					>
						{#each row as tab, tabIdx (tabIdx)}
							{@const active = isActive(tab.href)}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={tab.href}
								title={tab.attention}
								class="
                relative flex items-center gap-1.5 rounded-t-lg px-3 text-sm font-medium whitespace-nowrap transition-colors
                {tabIdx > 0 ? '-ml-px' : ''}
                {active ? 'mb-[-2px]' : ''}
                {active
									? 'border-2 border-[var(--dash-border)] border-b-transparent bg-[var(--dash-bg)] text-[var(--dash-primary)]'
									: `${inset ? 'bg-[var(--dash-bg-inset)]' : 'bg-[var(--dash-bg)]'} border-x border-t border-[var(--dash-border)] border-b-transparent text-[var(--dash-text)] hover:bg-[var(--dash-card)]`}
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
				<div
					class="relative border-b-2 border-[var(--dash-border)]"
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
	 * On a phone the panel is one surface: the sections' colour out to the
	 * screen's edges and down to its bottom, whatever the tab holds, and the
	 * sections on it touch, divided by the top line each one draws. Painted as
	 * a shadow, which reaches the bottom without adding anything to scroll to:
	 * offset down by its own spread, so it extends sideways and downwards and
	 * never over the header above.
	 */
	@media (width < 40rem) {
		.tab-panel {
			background: var(--dash-card);
			box-shadow: 0 100vmax 0 100vmax var(--dash-card);
		}
		.tab-panel :global(.tab-section:has(+ .tab-section)) {
			margin-block-end: 0;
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
