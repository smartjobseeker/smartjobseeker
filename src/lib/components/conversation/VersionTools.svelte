<script lang="ts">
	/**
	 * The small tools for reading a version: its changes, and copying its text.
	 *
	 * Quieter than the buttons under it, which change something. Copying is known by
	 * its icon. Comparing with the version before is not, and a phone has no tooltip
	 * to explain it, so that one keeps a word.
	 */
	import { copyText } from '#lib/texts/copy-text.ts';
	// The app shell's own button, beside the ones ConversationTimeline takes from there.
	import CopyButton from '../../../routes/(app)/components/CopyButton.svelte';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faRightLeft } from '@fortawesome/free-solid-svg-icons';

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
			class="flex h-6 items-center gap-1 rounded px-1.5 text-xs font-normal tracking-normal normal-case transition-colors max-sm:h-8 max-sm:px-2 {showingDiff
				? 'bg-[var(--dash-primary)]/20 text-[var(--dash-primary)] hover:bg-[var(--dash-primary)]/30'
				: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}"
		>
			<FontAwesomeIcon icon={faRightLeft} class="h-3 w-3" />
			Changes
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
