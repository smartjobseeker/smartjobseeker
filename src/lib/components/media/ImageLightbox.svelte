<script lang="ts">
	/**
	 * One picture, full size, over the page.
	 *
	 * A click anywhere but the picture closes it, as Escape and the close button
	 * do. Moved to `<body>` (see `portalToBody`), so it covers the viewport from
	 * inside a card or a scrolling list. Shown while it is mounted: the opener
	 * wraps it in an `{#if}` and clears its own flag in `onclose`.
	 *
	 * Given `onprev` and `onnext`, it is one of a set: the arrow keys and the
	 * buttons at the sides step through it, and `position` says where it is.
	 * The opener keeps the index and passes the picture that is now shown.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronLeft, faChevronRight, faTimes } from '@fortawesome/free-solid-svg-icons';
	import { portalToBody } from '#lib/actions/portal.ts';

	let {
		src,
		alt,
		/** Said under the picture, for one whose name is part of what is shown. */
		caption = null,
		/** Which of the set this is, counted from 0, when it is one of a set. */
		position = null,
		onprev,
		onnext,
		onclose
	}: {
		src: string;
		alt: string;
		caption?: string | null;
		position?: { index: number; count: number } | null;
		onprev?: () => void;
		onnext?: () => void;
		onclose: () => void;
	} = $props();

	const stepping = $derived(!!(onprev && onnext) && (position?.count ?? 2) > 1);

	function onkeydown(event: KeyboardEvent) {
		if (!stepping || event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === 'ArrowLeft') {
			event.preventDefault();
			onprev?.();
		} else if (event.key === 'ArrowRight') {
			event.preventDefault();
			onnext?.();
		}
	}
</script>

<svelte:window {onkeydown} />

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
	{#if stepping}
		<button
			type="button"
			onclick={onprev}
			class="pointer-events-auto absolute top-1/2 left-4 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20"
			aria-label="Previous picture"
			title="Previous (←)"
		>
			<FontAwesomeIcon icon={faChevronLeft} class="h-5 w-5 text-white" />
		</button>
		<button
			type="button"
			onclick={onnext}
			class="pointer-events-auto absolute top-1/2 right-4 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 transition-colors hover:bg-white/20"
			aria-label="Next picture"
			title="Next (→)"
		>
			<FontAwesomeIcon icon={faChevronRight} class="h-5 w-5 text-white" />
		</button>
	{/if}
	<img
		{src}
		{alt}
		class="pointer-events-auto max-h-full min-h-0 max-w-full rounded-lg object-contain"
	/>
	{#if caption}
		<p class="pointer-events-auto max-w-2xl text-center text-sm text-white">{caption}</p>
	{/if}
	{#if stepping && position}
		<p class="text-xs text-white/70" aria-live="polite">
			{position.index + 1} of {position.count}
		</p>
	{/if}
</div>
