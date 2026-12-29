<script lang="ts">
	/**
	 * Adds an import task: the user picks a site, and the server makes the task
	 * with a search worked out from their profile and match settings
	 * (`lib/server/import-tasks/quick-task.ts`). They land on the task's page,
	 * where Start is, and every setting for who wants another one.
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { track } from '#lib/tools/analytics.ts';
	import SitePicker, { type PickedSite, type SitePlatform } from './SitePicker.svelte';

	interface Props {
		platforms: SitePlatform[];
		/** This profile's import tasks, newest first, so the picker can tell which sites are in use. */
		tasks?: { id: number; platform_id: number | null }[];
		/** Whether a site that is not in the list may be added. Not in a demo. */
		allowCustom?: boolean;
		onCancel: () => void;
	}

	let { platforms, tasks = [], allowCustom = true, onCancel }: Props = $props();

	let formEl = $state<HTMLFormElement | null>(null);
	let picked = $state<PickedSite | null>(null);

	async function add(site: PickedSite) {
		if (picked) return;
		picked = site;
		// The hidden field has to hold the site before the form is sent.
		await tick();
		formEl?.requestSubmit();
	}

	/** Someone asked to add a task, so an address can be typed or pasted straight away. */
	function focusSite(node: HTMLElement) {
		node.querySelector<HTMLInputElement>('#add-platform')?.focus();
	}
</script>

<form
	bind:this={formEl}
	method="POST"
	action="?/create"
	class="space-y-2 rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4 sm:p-5"
	use:focusSite
	use:enhance={() =>
		async ({ result, update }) => {
			if (result.type === 'success' && result.data && 'taskId' in result.data) {
				track('search_task_created');
				await goto(resolve('/(app)/jobs/import/tasks/[id]', { id: String(result.data.taskId) }));
				return;
			}
			picked = null;
			// Without this `form` never updates and the page's error banner stays
			// empty. `reset: false` keeps the address they typed.
			await update({ reset: false });
		}}
>
	<div class="flex items-start justify-between gap-3">
		<h3 class="text-lg font-semibold text-[var(--dash-text)]">Where should we look for jobs?</h3>
		<button
			type="button"
			onclick={onCancel}
			class="shrink-0 text-sm text-[var(--dash-text-secondary)] hover:underline"
		>
			Cancel
		</button>
	</div>

	<SitePicker id="add-platform" {platforms} {tasks} {allowCustom} {picked} onPick={add} />

	{#if picked && 'address' in picked}
		<input type="hidden" name="address" value={picked.address} />
	{:else if picked}
		<input type="hidden" name="platform_id" value={picked.platformId} />
	{/if}
</form>
