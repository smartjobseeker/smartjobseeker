<script lang="ts">
	/**
	 * Nothing is written yet: ways to start it with the assistant, in its chat.
	 */
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faComments, faPencil } from '@fortawesome/free-solid-svg-icons';

	let { timeline }: { timeline: Timeline } = $props();

	const { host, turns } = $derived(timeline);
</script>

<div role="group" aria-label="With your assistant" class="flex flex-wrap items-center gap-2">
	<p class="mr-auto text-sm text-[var(--dash-text)]">
		With your assistant
		<span class="block text-xs text-[var(--dash-text-muted)]">
			It opens beside this page, and what it writes appears here.
		</span>
	</p>
	<button
		type="button"
		onclick={() => turns.askAssistant('draft')}
		disabled={turns.busy}
		class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
	>
		<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
		Write a draft
	</button>
	<button
		type="button"
		onclick={() => turns.askAssistant('advice')}
		disabled={turns.busy}
		class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)] px-3 py-1.5 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
	>
		<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
		Get advice
	</button>
	{#if host.onOpenAssistant}
		<button
			type="button"
			onclick={() => turns.toAssistant(host.onOpenAssistant!)}
			disabled={turns.busy}
			class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			Say what you want
		</button>
	{/if}
</div>
