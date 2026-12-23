<!--
	Every search task in one line. It replaced a card with the four latest runs,
	which left out a task that had been failing for longer than that.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { SearchTaskSummary } from '#lib/search-task-status.ts';
	import Card from './Card.svelte';

	let { summary }: { summary: SearchTaskSummary } = $props();
</script>

<Card padding="sm">
	<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
		<span class="text-[var(--dash-text)]">
			{#if summary.total === 0}
				No import tasks yet
			{:else}
				{summary.active} of {summary.total} import {summary.total === 1 ? 'task' : 'tasks'} active
			{/if}
		</span>
		{#if summary.blocked > 0}
			<span class="font-medium text-[var(--dash-warning)]">{summary.blocked} waiting for you</span>
		{/if}
		{#if summary.failing > 0}
			<span class="font-medium text-[var(--dash-error)]">{summary.failing} failing</span>
		{/if}
		{#if summary.partial > 0}
			<span class="text-[var(--dash-text-secondary)]">{summary.partial} with a warning</span>
		{/if}
		<a
			href={resolve('jobs/import/tasks')}
			class="ml-auto text-[var(--dash-primary)] hover:underline"
		>
			{summary.total === 0 ? 'Add' : 'Manage'}
		</a>
	</div>
</Card>
