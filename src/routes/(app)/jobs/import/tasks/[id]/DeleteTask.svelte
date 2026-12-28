<script lang="ts">
	// Deleting the task: a quiet last row of its settings, which asks before it does it.
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';

	let { taskId }: { taskId: number } = $props();

	let isDeleting = $state(false);
	let showDeleteConfirm = $state(false);
	let deleteError = $state('');

	async function deleteTask() {
		isDeleting = true;
		deleteError = '';
		try {
			const res = await fetch(`/api/import-tasks/${taskId}`, {
				method: 'DELETE'
			});
			if (res.ok) {
				goto(resolve('jobs/import/tasks'));
				return;
			}
			const answer = await res.json().catch(() => null);
			deleteError = answer?.message ?? 'Deleting did not work. Please try again.';
		} catch {
			deleteError = 'Deleting did not work. Please try again.';
		} finally {
			isDeleting = false;
		}
	}
</script>

<div class="px-4 py-3 sm:px-6">
	{#if showDeleteConfirm}
		<div class="flex flex-wrap items-center gap-3">
			<span class="text-sm text-[var(--dash-text)]">
				Delete this task and all its run history? This can't be undone.
			</span>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={deleteTask}
					disabled={isDeleting}
					class="rounded bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-700 disabled:opacity-50"
				>
					{#if isDeleting}
						<Spinner size="w-3 h-3" class="mr-1" />
					{/if}
					Yes, delete
				</button>
				<button
					type="button"
					onclick={() => (showDeleteConfirm = false)}
					class="rounded border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
			</div>
		</div>
		{#if deleteError}
			<p role="alert" class="mt-2 text-sm text-red-500">{deleteError}</p>
		{/if}
	{:else}
		<button
			type="button"
			onclick={() => (showDeleteConfirm = true)}
			class="flex items-center gap-2 text-sm text-[var(--dash-text-muted)] transition-colors hover:text-red-500"
		>
			<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
			Delete this import task
		</button>
	{/if}
</div>
