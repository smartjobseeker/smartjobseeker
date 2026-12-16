<script lang="ts">
	/**
	 * One picture, full size, over the page.
	 *
	 * A click anywhere but the picture closes it, as Escape and the close button
	 * do. Moved to `<body>` (see `portalToBody`), so it covers the viewport from
	 * inside a card or a scrolling list. Shown while it is mounted: the opener
	 * wraps it in an `{#if}` and clears its own flag in `onclose`.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTimes } from '@fortawesome/free-solid-svg-icons';
	import { portalToBody } from '#lib/actions/portal.ts';

	let {
		src,
		alt,
		/** Said under the picture, for one whose name is part of what is shown. */
		caption = null,
		onclose
	}: {
		src: string;
		alt: string;
		caption?: string | null;
		onclose: () => void;
	} = $props();
</script>

<button
	type="button"
	use:portalToBody
	class="fixed inset-0 z-40 bg-black/80"
	onclick={onclose}
	tabindex="-1"
	aria-label="Close preview"
></button>
<div
	use:portalToBody={{ onClose: onclose }}
	role="dialog"
	aria-modal="true"
	aria-label={alt}
	class="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 p-4"
>
	<button
		type="button"
		onclick={onclose}
		class="pointer-events-auto absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20"
		aria-label="Close preview"
	>
		<FontAwesomeIcon icon={faTimes} class="h-5 w-5 text-white" />
	</button>
	<img
		{src}
		{alt}
		class="pointer-events-auto max-h-full min-h-0 max-w-full rounded-lg object-contain"
	/>
	{#if caption}
		<p class="pointer-events-auto max-w-2xl text-center text-sm text-white">{caption}</p>
	{/if}
</div>
