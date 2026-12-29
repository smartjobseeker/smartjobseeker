<script lang="ts">
	// The way back to the list, the platform with the task's note, and the way to
	// its settings.
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faGear } from '@fortawesome/free-solid-svg-icons';
	import PlatformLogo from '#lib/components/PlatformLogo.svelte';

	let { searchTask }: { searchTask: PageData['searchTask'] } = $props();
</script>

<div class="space-y-3">
	<a
		href={resolve('jobs/import/tasks')}
		class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" />
		All Import Tasks
	</a>
	<div class="flex items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-3">
			<PlatformLogo platformId={searchTask.job_platform?.id} size="w-7 h-7" class="shrink-0" />
			<div class="min-w-0">
				<h1 class="truncate text-xl font-semibold text-[var(--dash-text)]">
					{searchTask.job_platform?.name ?? 'Import task'}
				</h1>
				{#if searchTask.note}
					<p class="truncate text-sm text-[var(--dash-text-secondary)]">{searchTask.note}</p>
				{/if}
			</div>
		</div>
		<a
			href={resolve('/(app)/jobs/import/tasks/[id]/settings', { id: String(searchTask.id) })}
			class="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)]"
		>
			<FontAwesomeIcon icon={faGear} class="h-4 w-4" />
			Settings
		</a>
	</div>
</div>
