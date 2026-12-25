<script lang="ts">
	// The way back to the list, the platform, and the task's note.
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck, faPencil } from '@fortawesome/free-solid-svg-icons';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import PlatformLogo from '#lib/components/PlatformLogo.svelte';
	import type { TaskNote } from './task-note.svelte';

	let { searchTask, note }: { searchTask: PageData['searchTask']; note: TaskNote } = $props();
</script>

<!-- Header -->
<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
	<a
		href={resolve('jobs/import/tasks')}
		class="flex shrink-0 items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
		<span class="text-sm">All Import Tasks</span>
	</a>
	<span class="hidden text-lg text-[var(--dash-text-muted)] sm:inline">·</span>
	<div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
		<div class="flex shrink-0 items-center gap-3">
			{#if searchTask.job_platform}
				<PlatformLogo platformId={searchTask.job_platform.id} size="w-5 h-5" />
				<span class="text-lg font-medium text-[var(--dash-text)]">
					{searchTask.job_platform.name}
				</span>
			{/if}
			{#if !note.isEditing && !searchTask.note}
				<button
					onclick={() => {
						note.isEditing = true;
					}}
					class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
					title="Add note"
				>
					<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
				</button>
			{/if}
		</div>
		{#if note.isEditing}
			<span class="hidden text-lg text-[var(--dash-text-secondary)] sm:inline">—</span>
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<input
					type="text"
					bind:value={note.input}
					onblur={note.field.flush}
					autocomplete="off"
					placeholder="e.g., Remote only, senior roles"
					class="min-w-0 flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-base text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === 'Escape') note.close();
					}}
				/>
				<AutoSaveIndicator field={note.field} />
				<button
					onclick={note.close}
					class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
					title="Done"
					aria-label="Done editing note"
				>
					<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" />
				</button>
			</div>
		{:else if searchTask.note}
			<div class="flex min-w-0 items-center gap-2">
				<span class="hidden text-lg text-[var(--dash-text-secondary)] sm:inline">—</span>
				<span class="truncate text-lg text-[var(--dash-text-secondary)]">{searchTask.note}</span>
				<button
					onclick={() => {
						note.isEditing = true;
					}}
					class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
					title="Edit note"
				>
					<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
				</button>
			</div>
		{/if}
	</div>
</div>
