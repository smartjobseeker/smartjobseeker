<!--
	How many import tasks need a look, each count a link to the list with only
	those. Renders nothing when there are none. As `chips` they are the list's own
	filter: the one in use is filled in, and clicking it again clears it.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTimes } from '@fortawesome/free-solid-svg-icons';
	import {
		TASK_ATTENTIONS,
		type SearchTaskSummary,
		type TaskAttention
	} from '#lib/search-task-status.ts';

	let {
		summary,
		chips = false,
		current = null
	}: { summary: SearchTaskSummary; chips?: boolean; current?: TaskAttention | null } = $props();

	const LOOK: Record<TaskAttention, { label: string; text: string; chip: string; on: string }> = {
		blocked: {
			label: 'waiting for you',
			text: 'font-medium text-[var(--dash-warning)]',
			chip: 'border-amber-500/40 text-amber-700 hover:bg-amber-500/10 dark:text-amber-400',
			on: 'border-amber-700 bg-amber-700 text-white hover:bg-amber-800'
		},
		failing: {
			label: 'failing',
			text: 'font-medium text-[var(--dash-error)]',
			chip: 'border-red-500/40 text-red-600 hover:bg-red-500/10 dark:text-red-400',
			on: 'border-red-600 bg-red-600 text-white hover:bg-red-700'
		},
		partial: {
			label: 'with a warning',
			text: 'text-[var(--dash-text-secondary)]',
			chip: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]',
			on: 'border-slate-600 bg-slate-600 text-white hover:bg-slate-700'
		}
	};
</script>

{#each TASK_ATTENTIONS as kind (kind)}
	{#if summary[kind] > 0}
		{@const look = LOOK[kind]}
		{@const on = current === kind}
		<a
			href="{resolve('jobs/import/tasks')}{on ? '' : `?show=${kind}`}"
			aria-current={on ? 'true' : undefined}
			title={on ? 'Clear filter' : undefined}
			class={chips
				? `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? look.on : look.chip}`
				: `${look.text} underline-offset-4 hover:underline`}
		>
			{summary[kind]}
			{look.label}
			{#if on}
				<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
			{/if}
		</a>
	{/if}
{/each}
