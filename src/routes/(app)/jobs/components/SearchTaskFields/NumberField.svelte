<script lang="ts">
	// A number within a sentence, where empty is the default: "Up to [25] jobs".
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { AutoSaveField } from '#lib/components/auto-save.svelte.ts';

	let {
		label,
		before,
		after,
		placeholder,
		max,
		value,
		field,
		oninput
	}: {
		label: string;
		before: string;
		after: string;
		/** What an empty field means. */
		placeholder: string;
		max?: number;
		value: string;
		field: AutoSaveField<number | null>;
		oninput: (value: string) => void;
	} = $props();
</script>

<div class="flex flex-wrap items-center gap-2 text-sm text-[var(--dash-text)]">
	{before}
	<input
		type="number"
		min="1"
		{max}
		{placeholder}
		aria-label={label}
		autocomplete="off"
		{value}
		oninput={(e) => oninput(e.currentTarget.value)}
		onblur={field.flush}
		class="w-20 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)]"
	/>
	{after}
	<AutoSaveIndicator {field} />
</div>
