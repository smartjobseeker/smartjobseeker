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
		 * `pills` for a tab bar inside a page that already has one: a segmented
		 * control rather than a second row of tabs, so the two never read as one
		 * navigation. Wide enough, the outer bar is a single row of underlined
		 * tabs, and an inner bar of the same kind looked like more of it. Pills
		 * wrap rather than stacking into folder tabs, which are the outer bar's.
		 */
		variant?: 'tabs' | 'pills';
	} = $props();

	// A bar's variant is fixed where it is written; context is set once.
	setCardsFlushOnMobile(untrack(() => variant) === 'pills');

	/**
	 * On a phone the pills are one row that scrolls sideways, so the tab that is
	 * open is scrolled into view, without moving the page.
	 */
	let pillsEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!pillsEl) return;
		const active = pillsEl.querySelector<HTMLElement>('[aria-current="page"]');
		if (!active) return;
		const left = active.offsetLeft - pillsEl.offsetLeft;
		const right = left + active.offsetWidth;
		if (left < pillsEl.scrollLeft) pillsEl.scrollLeft = left - 12;
		else if (right > pillsEl.scrollLeft + pillsEl.clientWidth)
			pillsEl.scrollLeft = right - pillsEl.clientWidth + 12;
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

		// Helper: compute total width of tabs[start..end) in a row
		const rowWidth = (start: number, end: number) => {
			let w = 0;
			for (let i = start; i < end; i++) {
				w += tabWidths[i] + (i > start ? gap : 0);
			}
			return w;
		};

		// First, determine how many rows we need via greedy pass
		let numRows = 1;
		let curWidth = 0;
		for (let i = 0; i < tabs.length; i++) {
			const needed = i > 0 && curWidth > 0 ? gap + tabWidths[i] : tabWidths[i];
			if (curWidth > 0 && curWidth + needed > maxWidth) {
				numRows++;
				curWidth = tabWidths[i];
			} else {
				curWidth += needed;
			}
		}

		// Distribute tabs evenly across numRows using dynamic programming.
		// Find split points that minimize the max row width.
		const n = tabs.length;
		if (numRows >= n) {
			const allRows = tabs.map((t) => [t]);
			return reorderForActiveTab(allRows);
		}

		const INF = 1e9;
		const dp: number[][] = Array.from({ length: n + 1 }, () => Array(numRows + 1).fill(INF));
		const choice: number[][] = Array.from({ length: n + 1 }, () => Array(numRows + 1).fill(0));
		dp[0][0] = 0;

		for (let r = 1; r <= numRows; r++) {
			for (let i = r; i <= n; i++) {
				for (let j = r - 1; j < i; j++) {
					const w = rowWidth(j, i);
					if (w > maxWidth && j < i - 1) continue;
					const cost = Math.max(dp[j][r - 1], w);
					if (cost < dp[i][r]) {
						dp[i][r] = cost;
						choice[i][r] = j;
					}
				}
			}
		}

		// Reconstruct split points
		const allRows: Tab[][] = [];
		let end = n;
		for (let r = numRows; r >= 1; r--) {
			const start = choice[end][r];
			allRows.unshift(tabs.slice(start, end));
			end = start;
		}

		return reorderForActiveTab(allRows);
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

<!-- From sm up, a segmented control on a tinted track. On a phone, a strip
     across the screen on the sections' own surface, scrolling sideways rather
     than wrapping, so it reads as the head of what is below it. -->
{#snippet pillBar()}
	<div
		class="flex flex-wrap items-center gap-2 max-sm:-mx-4 max-sm:border-t max-sm:border-[var(--dash-border)] max-sm:bg-[var(--dash-card)]"
	>
		<nav
			bind:this={pillsEl}
			class="pill-strip flex gap-1 p-1 max-sm:min-w-0 max-sm:flex-1 max-sm:overflow-x-auto max-sm:px-3 max-sm:py-2 sm:flex-wrap sm:rounded-lg sm:bg-[var(--dash-bg-inset)]"
		>
			{#each tabs as tab, i (i)}
				{@const active = isActive(tab.href)}
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={tab.href}
					title={tab.attention}
					aria-current={active ? 'page' : undefined}
					class="flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors {active
						? 'text-[var(--dash-primary)] max-sm:bg-[var(--dash-primary)]/10 sm:bg-[var(--dash-card)] sm:shadow-sm'
						: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)] max-sm:hover:bg-[var(--dash-bg-inset)] sm:hover:bg-[var(--dash-card)]/60'}"
				>
					{#if tab.icon}<FontAwesomeIcon icon={tab.icon} class="h-3.5 w-3.5" />{/if}
					{tab.label}
					{@render badges(tab, active)}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/each}
		</nav>
		{#if aside}
			<div class="ml-auto flex items-center">{@render aside()}</div>
		{/if}
	</div>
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
	.pill-strip {
		scrollbar-width: none;
	}
	.pill-strip::-webkit-scrollbar {
		display: none;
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
