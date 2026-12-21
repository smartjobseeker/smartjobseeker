<script lang="ts">
	import type { DiffSegment } from '#lib/utils/word-diff.ts';
	import { DIFF_ADDED_CLASS, DIFF_REMOVED_CLASS } from '#lib/utils/markdown-diff.ts';

	/**
	 * A word diff as inline marks: added in green, removed in red and struck
	 * through, unchanged as plain text.
	 *
	 * Renders inside whatever text container the caller has — a `<pre>` for a
	 * full document, a `<dd>` for a one-line value — so a change reads the same
	 * everywhere it is reviewed. No wrapper element and no whitespace of its own:
	 * inside a `<pre>` either would print.
	 *
	 * `strike` off is for the old half of a split diff, which is a whole text in
	 * its own pane: marked red it still says what went, and it still reads.
	 */
	let { segments, strike = true }: { segments: DiffSegment[]; strike?: boolean } = $props();
</script>

{#each segments as seg, i (i)}{#if seg.type === 'added'}<span class={DIFF_ADDED_CLASS}>
			{seg.text}
		</span>{:else if seg.type === 'removed'}<span
			class={DIFF_REMOVED_CLASS}
			class:line-through={strike}
		>
			{seg.text}
		</span>{:else}{seg.text}{/if}{/each}
