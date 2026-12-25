<script lang="ts">
	/**
	 * A button that marks a version: as final, sent, in use, or back again.
	 */
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { VersionMark } from '#lib/texts/text-marks.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faPaperPlane } from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		mark,
		label,
		title
	}: {
		timeline: Timeline;
		entry: ConversationEntry;
		mark: VersionMark;
		label: string;
		title: string;
	} = $props();

	const { host, turns } = $derived(timeline);
	const sets = $derived(mark === 'final' || mark === 'sent' || mark === 'accepted');
</script>

<button
	type="button"
	onclick={() => turns.markVersion(entry, mark)}
	disabled={turns.busy}
	aria-label={mark === 'accepted' ? `Use as ${host.applyNoun}` : undefined}
	{title}
	class="flex items-center gap-1 rounded border px-2 py-1 text-xs whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-sm:py-1.5 {sets
		? 'border-[var(--dash-success)]/40 text-[var(--dash-success)] hover:bg-[var(--dash-success-light)]'
		: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}"
>
	{#if sets}
		<FontAwesomeIcon icon={mark === 'sent' ? faPaperPlane : faCheck} class="h-2.5 w-2.5" />
	{/if}
	{label}
</button>
