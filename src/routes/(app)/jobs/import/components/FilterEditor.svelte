<script lang="ts">
	/**
	 * {@link FilterPicker} on an import task's settings: each choice is saved as it
	 * is made, all of them in one PATCH.
	 */
	import { untrack, type ComponentProps } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
	import type { SearchFilterValue } from '#lib/job-platforms/search-filters.ts';
	import FilterPicker from './FilterPicker.svelte';

	type Filters = Record<string, SearchFilterValue>;

	interface Props {
		taskId: number;
		initial: Filters;
		/** The task's site, to say which choices it has no filter for. */
		site?: ComponentProps<typeof FilterPicker>['site'];
		onSaved?: (saved: Filters) => void;
	}

	let { taskId, initial, site = null, onSaved }: Props = $props();

	// The field holds them as JSON: the picker changes its object in place, and a
	// string is a copy that can be compared. Seeded once, since the page mounts a
	// fresh editor per task.
	const seed = untrack(() => JSON.stringify(initial));
	let filters = $state<Filters>(JSON.parse(seed));
	const field = autoSaveField<string>({
		armOnInteraction: true,
		initial: seed,
		save: async (json) => {
			const saved = JSON.parse(json) as Filters;
			const res = await fetch(`/api/import-tasks/${taskId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ search_filters: saved })
			});
			if (!res.ok) throw new Error((await res.text()) || `Save failed (${res.status})`);
			onSaved?.(saved);
		},
		// An undo puts the old choices back; what was chosen since stays.
		onSaved: (json) => {
			if (field.value === json && JSON.stringify(filters) !== json) filters = JSON.parse(json);
		},
		debounceMs: 400
	});
	$effect(() => {
		field.set(JSON.stringify(filters));
	});
</script>

<div class="space-y-3" use:armOn={field.arm}>
	<FilterPicker bind:filters {site} />
	{#if field.status !== 'idle' || field.canUndo}
		<AutoSaveIndicator {field} />
	{/if}
</div>
