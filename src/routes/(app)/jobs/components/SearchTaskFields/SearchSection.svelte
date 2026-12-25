<script lang="ts">
	// Where a task searches (feed platforms) and the term it types in the site's own search.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { TaskFields } from './task-fields.svelte.ts';

	let { fields }: { fields: TaskFields } = $props();

	const { isFeed, showAdvancedSearch, searchTermField, searchLocationField } = $derived(fields);
</script>

<div class="space-y-3">
	{#if isFeed}
		<div>
			<h3 class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">
				Where <span class="font-normal">(optional)</span>
			</h3>
			<input
				type="text"
				bind:value={fields.searchLocationInput}
				onblur={searchLocationField.flush}
				autocomplete="off"
				placeholder="e.g. Netherlands, Germany, remote"
				class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)]"
			/>
			<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
				Countries, comma-separated. Add "remote" to include remote postings from anywhere. Empty
				means every country.
			</p>
			<div class="mt-2">
				<AutoSaveIndicator field={searchLocationField} />
			</div>
		</div>
	{/if}
	<!-- Search URL -->

	<!-- Search Term -->
	<!-- Edit: collapsible advanced search term -->
	<button
		type="button"
		onclick={() => (fields.showAdvancedSearch = !showAdvancedSearch)}
		class="flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)]"
	>
		{#if showAdvancedSearch}
			<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5" />
		{:else}
			<FontAwesomeIcon icon={faChevronRight} class="h-2.5 w-2.5" />
		{/if}
		Advanced
	</button>

	{#if showAdvancedSearch}
		<div>
			<h3 class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">
				Search Term <span class="font-normal">(optional)</span>
			</h3>
			<input
				type="text"
				bind:value={fields.searchTermInput}
				onblur={searchTermField.flush}
				autocomplete="off"
				placeholder="e.g., frontend developer amsterdam"
				class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)]"
			/>
			<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
				For sites that don't support search in the URL. The import types this into the search field.
			</p>
			<div class="mt-2">
				<AutoSaveIndicator field={searchTermField} />
			</div>
		</div>
	{/if}
</div>
