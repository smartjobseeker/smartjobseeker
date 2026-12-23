<script lang="ts">
	/**
	 * Under an editor whose text is kept as a draft: whether it is stored, and the
	 * choice when another window changed the same draft (text-draft.svelte.ts).
	 */
	import type { TextDraft } from '#lib/texts/text-draft.svelte.ts';

	let { draft }: { draft: TextDraft } = $props();
</script>

{#if draft.conflict}
	<div
		role="alert"
		class="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--dash-warning)] p-2 text-xs text-[var(--dash-text)]"
	>
		<p class="mr-auto">
			This draft was changed or finished in another window, so what you type here isn't saved.
		</p>
		<button type="button" class="dash-link" onclick={draft.takeTheirs}>Show the other one</button>
		<button type="button" class="dash-link" onclick={draft.keepMine}>Keep this one</button>
	</div>
{:else if draft.status === 'error'}
	<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">
		Your draft couldn't be saved.
		<button type="button" class="underline" onclick={draft.retry}>Try again</button>
	</p>
{:else if draft.active}
	<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
		{draft.status === 'saving'
			? 'Saving draft…'
			: 'Draft saved. You can carry on later, here or in another browser.'}
	</p>
{/if}
