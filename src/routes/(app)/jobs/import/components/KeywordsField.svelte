<script lang="ts">
	// What an import task searches for, saved as it is typed.
	import { untrack } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { autoSaveField } from '#lib/components/auto-save.svelte.ts';

	let {
		taskId,
		initial,
		onSaved
	}: {
		taskId: number;
		initial: string | null;
		onSaved: (keywords: string | null) => void;
	} = $props();

	// The page mounts a fresh one per task.
	let keywords = $state(untrack(() => initial ?? ''));
	const field = autoSaveField<string | null>({
		armOnInteraction: true,
		initial: untrack(() => initial?.trim() || null),
		save: async (value) => {
			const res = await fetch(`/api/import-tasks/${taskId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ search_term: value })
			});
			if (!res.ok) throw new Error((await res.text()) || `Save failed (${res.status})`);
			// Not in the field's own `onSaved`, which it no longer calls once the
			// settings are closed.
			onSaved(value);
		},
		// What was typed since stays; an undo puts the old words back.
		onSaved: (value) => {
			if ((keywords.trim() || null) !== value && field.value === value) keywords = value ?? '';
		},
		debounceMs: 700
	});
	$effect(() => {
		field.set(keywords.trim() || null);
	});
</script>

<div use:armOn={field.arm}>
	<div class="mb-1 flex items-baseline justify-between gap-3">
		<label
			class="text-xs font-medium text-[var(--dash-text-secondary)]"
			for="edit-keywords-{taskId}"
		>
			Keywords
		</label>
		<AutoSaveIndicator {field} />
	</div>
	<input
		id="edit-keywords-{taskId}"
		type="text"
		bind:value={keywords}
		onblur={field.flush}
		autocomplete="off"
		placeholder="e.g. python developer"
		class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
	/>
</div>
