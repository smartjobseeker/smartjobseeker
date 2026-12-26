<script lang="ts">
	/**
	 * The small tools for reading a version: its changes, and copying its text.
	 *
	 * Icons only, apart from the buttons under it that change something. What each
	 * does is its tooltip and its accessible name.
	 */
	import { copyText } from '#lib/texts/copy-text.ts';
	// The app shell's own button, beside the ones ConversationTimeline takes from there.
	import CopyButton from '../../../routes/(app)/components/CopyButton.svelte';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCodeCompare } from '@fortawesome/free-solid-svg-icons';

	let {
		entry,
		hasPrevious,
		showingDiff,
		onToggleDiff
	}: {
		entry: ConversationEntry;
		/** Whether there is an earlier version to compare this one with. */
		hasPrevious: boolean;
		showingDiff: boolean;
		onToggleDiff: () => void;
	} = $props();

	const toggleLabel = $derived(showingDiff ? 'Hide changes' : 'Show changes');
</script>

<div class="flex items-center gap-0.5">
	{#if hasPrevious}
		<button
			type="button"
			onclick={onToggleDiff}
			aria-label={toggleLabel}
			title={toggleLabel}
			class="flex h-6 w-6 items-center justify-center rounded transition-colors max-sm:h-8 max-sm:w-8 {showingDiff
				? 'bg-[var(--dash-primary)]/20 text-[var(--dash-primary)] hover:bg-[var(--dash-primary)]/30'
				: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}"
		>
			<FontAwesomeIcon icon={faCodeCompare} class="h-3 w-3" />
		</button>
	{/if}
	<CopyButton
		text={copyText(entry.content ?? '')}
		size="sm"
		label="Copy"
		title="Copy the text of this version"
		compact
	/>
</div>
