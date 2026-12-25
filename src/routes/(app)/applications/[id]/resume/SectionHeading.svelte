<script lang="ts">
	// The heading of one section of the "Document for this job" card.
	import type { IconDefinition } from '@fortawesome/fontawesome-common-types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';

	let {
		icon,
		title,
		detail = ''
	}: { icon: IconDefinition; title: string; detail?: string } = $props();
</script>

<div class="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
	<h3 class="flex items-center gap-2 text-sm font-semibold text-[var(--dash-text)]">
		<FontAwesomeIcon {icon} class="h-3.5 w-3.5 text-[var(--dash-primary)]" />
		{title}
	</h3>
	{#if detail}
		<span class="text-xs text-[var(--dash-text-secondary)]">{detail}</span>
	{/if}
</div>
