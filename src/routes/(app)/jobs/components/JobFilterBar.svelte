<script lang="ts">
	// The box above the list: the filters, the staff menu and the search field.
	import type { PageData } from '../$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faSearch, faTimes } from '@fortawesome/free-solid-svg-icons';
	import ClearMatchesMenu from './ClearMatchesMenu.svelte';
	import MultiChoiceFilters from './MultiChoiceFilters.svelte';
	import SingleChoiceFilters from './SingleChoiceFilters.svelte';
	import type { JobFilters } from '../job-filters.svelte';

	let {
		data,
		filters,
		clearMatchResult = $bindable()
	}: {
		data: PageData;
		filters: JobFilters;
		clearMatchResult: { count: number } | null;
	} = $props();

	let isStaff = $derived(!!data.user?.is_staff || !!data.user?.is_admin);
	let platforms = $derived(data.platforms);
	let searchInputEl: HTMLInputElement;
</script>

<!-- Filters -->
<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 sm:p-4">
	<div class="flex flex-col gap-2">
		<div class="flex items-start gap-2">
			<div class="flex grow flex-wrap items-center gap-2">
				<SingleChoiceFilters {data} {filters} />

				<MultiChoiceFilters {platforms} {filters} />

				{#if filters.hasActiveFilters}
					<button
						type="button"
						onclick={filters.clearFilters}
						class="flex items-center gap-1.5 rounded-md border border-[var(--dash-border)] px-2.5 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
					>
						<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
						Clear filters
					</button>
				{/if}
			</div>

			{#if isStaff}
				<ClearMatchesMenu bind:clearMatchResult />
			{/if}
		</div>

		<!-- Search -->
		<div class="flex">
			<div class="relative flex-1">
				<FontAwesomeIcon
					icon={faSearch}
					class="absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--dash-text-muted)]"
				/>
				<input
					type="text"
					bind:value={filters.searchInput}
					bind:this={searchInputEl}
					onkeydown={(e) => e.key === 'Enter' && filters.applySearch()}
					onfocus={() => {
						filters.openDropdown = null;
					}}
					placeholder="Search..."
					aria-label="Search jobs"
					class="w-full rounded-l-md border border-[var(--dash-border)] bg-[var(--dash-bg)] py-1.5 pr-7 pl-7 text-xs text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				{#if filters.searchInput}
					<button
						type="button"
						onclick={() => {
							filters.searchInput = '';
							filters.applySearch();
							searchInputEl?.focus();
						}}
						class="absolute top-1/2 right-2 -translate-y-1/2 p-0.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						aria-label="Clear search"
					>
						<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
					</button>
				{/if}
			</div>
			<button
				type="button"
				onclick={filters.applySearch}
				class="flex items-center gap-1.5 rounded-r-md bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faSearch} class="h-3 w-3" />
				Search
			</button>
		</div>
	</div>
</div>
