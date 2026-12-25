<script lang="ts">
	/**
	 * Writing or pasting an own version of the text, below the timeline.
	 */
	import SimpleEditor from '#lib/components/SimpleEditor.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import DraftStatus from './DraftStatus.svelte';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faComments, faRobot } from '@fortawesome/free-solid-svg-icons';

	let { timeline }: { timeline: Timeline } = $props();

	const { host, versions, turns, editing } = $derived(timeline);
</script>

<div class="space-y-2 rounded-lg border border-[var(--dash-border)] p-3">
	<p class="text-xs font-medium text-[var(--dash-text-secondary)]">Your own version</p>
	{#key editing.editorMount}
		<SimpleEditor
			bind:content={editing.composerContent}
			markdown={true}
			placeholder={host.placeholder}
			onUpdate={editing.keepComposer}
		/>
	{/key}
	<div class="flex flex-wrap items-center justify-end gap-2">
		<button
			type="button"
			onclick={() => {
				if (editing.composerFilled) editing.confirmDiscard = true;
				else editing.closeEditors();
			}}
			disabled={turns.busy}
			class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{editing.composerFilled ? 'Discard' : 'Cancel'}
		</button>
		<button
			type="button"
			onclick={() =>
				editing.saveAndReview(editing.composerContent, () => {
					editing.composerContent = '';
					editing.composerOpen = false;
				})}
			disabled={turns.busy || !editing.composerContent.trim()}
			class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{#if turns.busy && turns.busyMode === 'review'}
				<Spinner size="w-3 h-3" />
				Reviewing…
			{:else}
				<FontAwesomeIcon icon={versions.ownAi ? faRobot : faComments} class="h-3 w-3" />
				{versions.saveAndReviewLabel}
			{/if}
		</button>
		<button
			type="button"
			onclick={() =>
				turns.run('followup', async () => {
					await editing.saveVersion(editing.composerContent);
					editing.composerContent = '';
					editing.composerOpen = false;
				})}
			disabled={turns.busy || !editing.composerContent.trim()}
			class="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/20 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
			Save my version
		</button>
	</div>
	<!-- Below the buttons: it comes and goes while they are being clicked. -->
	{#if editing.draft}<DraftStatus draft={editing.draft} />{/if}
</div>
