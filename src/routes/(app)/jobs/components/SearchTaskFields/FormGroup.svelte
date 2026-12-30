<script lang="ts">
	// One group of an import task's settings: what it is about on the left, its
	// controls on the right, and above each other where there is no room for that.
	import type { Snippet } from 'svelte';

	let {
		name,
		title,
		hint = null,
		children
	}: {
		/** What `?settings=<name>` calls it. */
		name: string;
		title: string;
		hint?: string | null;
		children: Snippet;
	} = $props();
</script>

<section
	id="settings-{name}"
	aria-labelledby="settings-{name}-title"
	class="grid scroll-mt-20 gap-x-8 gap-y-3 px-4 py-6 sm:px-6 lg:grid-cols-[12rem_minmax(0,1fr)]"
>
	<div>
		<h3 id="settings-{name}-title" class="text-sm font-medium text-[var(--dash-text)]">{title}</h3>
		{#if hint}
			<p class="mt-1 text-xs text-[var(--dash-text-muted)]">{hint}</p>
		{/if}
	</div>
	<div class="max-w-2xl min-w-0 space-y-4">
		{@render children()}
	</div>
</section>
