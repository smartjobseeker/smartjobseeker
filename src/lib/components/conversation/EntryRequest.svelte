<script lang="ts">
	/**
	 * What the user asked in a turn, which can be changed and sent again.
	 */
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPencil, faRotateRight } from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		entryIndex
	}: { timeline: Timeline; entry: ConversationEntry; entryIndex: number } = $props();

	const { host, versions, turns } = $derived(timeline);
</script>

<div class="ml-6 rounded-lg border border-blue-500/20 bg-blue-500/10 p-2">
	<div class="mb-0.5 flex items-center justify-between">
		<div class="flex items-center gap-1.5">
			<div
				class="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-blue-500/15"
			>
				<FontAwesomeIcon icon={faPencil} class="h-2 w-2 text-blue-600" />
			</div>
			<p class="text-xs text-[var(--dash-text-muted)]">Your feedback</p>
		</div>
		{#if versions.ownAi && turns.editingFeedbackIndex !== entryIndex && !turns.busy}
			<div class="flex items-center gap-2">
				{#if host.onDelete && !entry.content && !entry.aiFeedback}
					<button
						type="button"
						onclick={() =>
							turns.run('followup', () =>
								host.onSendFollowup(entry.userRequest!, {
									updateContent: true,
									replaceVersionId: entry.versionId,
									lastShownId: versions.lastShownId
								})
							)}
						class="flex items-center gap-1 text-xs text-[var(--dash-primary)] transition-colors hover:text-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faRotateRight} class="h-2 w-2" />
						Regenerate
					</button>
				{/if}
				<button
					type="button"
					onclick={() => {
						turns.editingFeedbackIndex = entryIndex;
						turns.editingFeedbackText = entry.userRequest!;
					}}
					class="flex items-center gap-1 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
				>
					<FontAwesomeIcon icon={faPencil} class="h-2 w-2" />
					Edit
				</button>
			</div>
		{/if}
	</div>
	{#if turns.editingFeedbackIndex === entryIndex}
		<AutoGrowTextarea
			bind:value={turns.editingFeedbackText}
			minRows={3}
			maxRows={12}
			disabled={turns.busy}
			class="mt-1 w-full rounded-md border border-[var(--dash-border)] px-2 py-1.5 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
		/>
		<div class="mt-1.5 flex items-center gap-1.5">
			<button
				type="button"
				onclick={() =>
					turns.run('followup', async () => {
						await host.onSendFollowup(turns.editingFeedbackText, {
							updateContent: true,
							replaceVersionId: entry.versionId,
							lastShownId: versions.lastShownId
						});
						turns.feedbackText = '';
						turns.editingFeedbackIndex = null;
					})}
				disabled={turns.busy || !turns.editingFeedbackText.trim()}
				class="flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{#if turns.busy && turns.busyMode === 'followup'}
					<Spinner size="w-2.5 h-2.5" />
					Resending...
				{:else}
					Resend
				{/if}
			</button>
			<button
				type="button"
				onclick={() => {
					turns.editingFeedbackIndex = null;
				}}
				disabled={turns.busy}
				class="rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				Cancel
			</button>
		</div>
	{:else}
		<p class="text-sm whitespace-pre-wrap text-[var(--dash-text)]">{entry.userRequest}</p>
	{/if}
</div>
