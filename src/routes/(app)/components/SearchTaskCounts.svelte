<!--
	How many import tasks need a look, each count a link to the list with only
	those. Renders nothing when there are none.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		TASK_ATTENTIONS,
		type SearchTaskSummary,
		type TaskAttention
	} from '#lib/search-task-status.ts';

	let { summary, current = null }: { summary: SearchTaskSummary; current?: TaskAttention | null } =
		$props();

	const LOOK: Record<TaskAttention, { label: string; class: string }> = {
		blocked: { label: 'waiting for you', class: 'font-medium text-[var(--dash-warning)]' },
		failing: { label: 'failing', class: 'font-medium text-[var(--dash-error)]' },
		partial: { label: 'with a warning', class: 'text-[var(--dash-text-secondary)]' }
	};
</script>

{#each TASK_ATTENTIONS as kind (kind)}
	{#if summary[kind] > 0}
		<a
			href="{resolve('jobs/import/tasks')}?show={kind}"
			aria-current={current === kind ? 'true' : undefined}
			class="{LOOK[kind].class} underline-offset-4 hover:underline {current === kind
				? 'underline'
				: ''}"
		>
			{summary[kind]}
			{LOOK[kind].label}
		</a>
	{/if}
{/each}
