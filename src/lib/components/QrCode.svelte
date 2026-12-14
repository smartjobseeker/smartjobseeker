<script lang="ts">
	/**
	 * A piece of text as a QR code, drawn in the browser (#lib/qr/encode).
	 *
	 * Always dark on white with the standard's margin of four modules, whatever
	 * the theme: a phone reads it off the screen, and a code that follows a dark
	 * theme reads badly or not at all. Renders nothing when the text is too
	 * long for a code, so the caller shows the text as well.
	 */
	import { encodeQr } from '#lib/qr/encode.ts';

	let { text, label = 'QR code' }: { text: string; label?: string } = $props();

	const MARGIN = 4;

	let code = $derived(encodeQr(text));
	let path = $derived(
		code
			? code.modules
					.map((row, y) =>
						row.map((dark, x) => (dark ? `M${x + MARGIN} ${y + MARGIN}h1v1h-1z` : '')).join('')
					)
					.join('')
			: ''
	);
</script>

{#if code}
	<svg
		viewBox="0 0 {code.size + 2 * MARGIN} {code.size + 2 * MARGIN}"
		role="img"
		aria-label={label}
		shape-rendering="crispEdges"
		class="h-48 w-48 rounded"
	>
		<rect width="100%" height="100%" fill="#ffffff" />
		<path d={path} fill="#000000" />
	</svg>
{/if}
