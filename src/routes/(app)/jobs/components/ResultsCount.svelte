<script lang="ts">
	// How many jobs the list has, and how many are left out of it and why.
	import type { PageData } from '../$types';
	import { resolve } from '$app/paths';
	import { navigating } from '$app/state';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { JobFilters } from '../job-filters.svelte';

	let {
		data,
		filters,
		loadedCount,
		viewHref,
		viewLabel
	}: {
		data: PageData;
		filters: JobFilters;
		loadedCount: number;
		/** The list the marked jobs were left out of. */
		viewHref: string | undefined;
		viewLabel: string | undefined;
	} = $props();

	let totalCount = $derived(data.totalCount);
</script>

<!-- Results Count -->
<div class="text-sm text-[var(--dash-text-secondary)]">
	{#if navigating.to && loadedCount === 0}
		<span class="flex items-center gap-2">
			<Spinner size="w-4 h-4" />
			Loading...
		</span>
	{:else if filters.showingMarked}
		{totalCount.toLocaleString()}
		{totalCount === 1 ? 'job' : 'jobs'} you marked Not interested.
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a href={viewHref} class="text-[var(--dash-primary)] hover:underline">
			Back to {viewLabel}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{:else if totalCount === 0}
		No jobs found
	{:else if totalCount === 1}
		1 job found
	{:else}
		{totalCount.toLocaleString()} jobs found
		{#if loadedCount < totalCount}
			<span class="mx-1">•</span>
			showing {loadedCount.toLocaleString()}
		{/if}
	{/if}
	{#if data.pay.hidden}
		<p class="mt-1 text-xs">
			{data.pay.hidden.toLocaleString()}
			{data.pay.hidden === 1 ? 'job pays' : 'jobs pay'} below your ask and
			{data.pay.hidden === 1 ? 'is' : 'are'} hidden.
			<button
				type="button"
				onclick={() => filters.setPay('any')}
				class="text-[var(--dash-primary)] hover:underline"
			>
				Show them
			</button>
			{#if data.pay.isDefault}
				<span class="text-[var(--dash-text-muted)]">
					(your default in
					<a
						href={resolve('/(app)/jobs/import/config')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Match Config
					</a>)
				</span>
			{/if}
		</p>
	{/if}
	{#if data.markedHidden}
		<!-- With the pay filter spelled out: on marked jobs the default is off,
		     and the link would list more jobs than this line counts. -->
		<p class="mt-1 text-xs">
			{data.markedHidden.toLocaleString()}
			{data.markedHidden === 1 ? 'job' : 'jobs'} you marked Not interested
			{data.markedHidden === 1 ? 'is' : 'are'} hidden.
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={filters.buildUrl({
					status: 'rejected',
					pay: data.pay.mode === 'any' ? filters.payFilter : data.pay.mode
				})}
				class="text-[var(--dash-primary)] hover:underline"
			>
				Show {data.markedHidden === 1 ? 'it' : 'them'}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>
	{/if}
</div>
