<script lang="ts">
	// Deleting the task, folded away. The page keys this on the task, so each one starts
	// from its own saved state.
	import Card from '../../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import { faChevronDown, faChevronRight, faCog, faTrash } from '@fortawesome/free-solid-svg-icons';

	let { taskId, uiPreferences }: { taskId: number; uiPreferences: PageData['uiPreferences'] } =
		$props();

	// Settings section (danger zone) — collapsed by default
	let settingsOpen = $state(
		untrack(() => {
			const v = (uiPreferences as Record<string, unknown>)['task_sections_settings'];
			return v === undefined ? false : Boolean(v);
		})
	);

	function toggleSettingsSection() {
		settingsOpen = !settingsOpen;
		fetch(`/api/import-tasks/${taskId}/ui-preferences`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ task_sections_settings: settingsOpen })
		}).catch(() => {});
	}

	// Delete task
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

<Card>
	<button
		type="button"
		onclick={toggleSettingsSection}
		class="flex w-full items-center gap-2 p-4 text-left"
	>
		{#if settingsOpen}
			<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3 text-[var(--dash-text-muted)]" />
		{:else}
			<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3 text-[var(--dash-text-muted)]" />
		{/if}
		<FontAwesomeIcon icon={faCog} class="h-4 w-4 text-[var(--dash-text-muted)]" />
		<h3 class="text-sm font-medium tracking-wide text-[var(--dash-text-muted)] uppercase">
			Settings
		</h3>
	</button>

	{#if settingsOpen}
		<div class="space-y-4 px-4 pb-4">
			<div class="border-t border-[var(--dash-border)] pt-2">
				<h4 class="mb-2 text-sm font-medium text-red-500">Danger Zone</h4>
				{#if showDeleteConfirm}
					<div class="flex flex-wrap items-center gap-3">
						<span class="text-sm text-[var(--dash-text)]">
							Are you sure? This will permanently delete this task and all its run history.
						</span>
						<div class="flex items-center gap-2">
							<button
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
						onclick={() => (showDeleteConfirm = true)}
						class="flex items-center gap-2 rounded border border-red-300 px-3 py-1.5 text-sm text-red-500 transition-colors hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-950"
					>
						<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
						Delete this search task
					</button>
				{/if}
			</div>
		</div>
	{/if}
</Card>
