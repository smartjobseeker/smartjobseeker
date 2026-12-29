<script lang="ts">
	/**
	 * An amount that copies itself when clicked. It looks like the text around it
	 * until the pointer is on it: a page full of amounts would be a page full of
	 * copy icons. It copies the bare number, which a form or a spreadsheet takes.
	 */
	import { onDestroy } from 'svelte';
	import { formatCurrency } from '#lib/salary/conversion.ts';

	interface Props {
		amount: number;
		currency: string;
	}

	let { amount, currency }: Props = $props();

	const rounded = $derived(Math.round(amount));
	const shown = $derived(formatCurrency(rounded, currency));
	let result = $state<string | null>(null);
	let timeout: ReturnType<typeof setTimeout> | undefined;

	async function copy(e: MouseEvent) {
		// In a line that opens on a click, copying is all this click does.
		e.preventDefault();
		e.stopPropagation();
		try {
			await navigator.clipboard.writeText(String(rounded));
			result = 'Copied';
		} catch {
			result = "Couldn't copy";
		}
		clearTimeout(timeout);
		timeout = setTimeout(() => (result = null), 1500);
	}

	onDestroy(() => clearTimeout(timeout));
</script>

<button type="button" class="copy-amount" onclick={copy} aria-label="Copy {shown}">
	{shown}<span class="bubble" class:visible={result != null} aria-hidden="true">
		{result ?? 'Copy'}
	</span>
</button><span class="sr-only" role="status">{result ?? ''}</span>

<style>
	.copy-amount {
		position: relative;
		display: inline;
		padding: 0;
		font: inherit;
		color: inherit;
		letter-spacing: inherit;
		white-space: nowrap;
		cursor: copy;
		border-radius: 0.125rem;
		text-underline-offset: 0.2em;
	}
	.copy-amount:focus-visible {
		outline: 2px solid var(--dash-primary);
		outline-offset: 2px;
	}
	.bubble {
		position: absolute;
		bottom: calc(100% + 0.25rem);
		left: 50%;
		z-index: 10;
		transform: translateX(-50%);
		padding: 0.125rem 0.375rem;
		border-radius: 0.25rem;
		background: var(--dash-text);
		color: var(--dash-card);
		font-size: 0.6875rem;
		font-weight: 500;
		line-height: 1rem;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.1s;
	}
	.bubble.visible,
	.copy-amount:focus-visible .bubble {
		opacity: 1;
	}
	/* Touch keeps an element hovered after a tap, which would leave "Copy" standing. */
	@media (hover: hover) {
		.copy-amount:hover {
			text-decoration: underline dotted;
		}
		.copy-amount:hover .bubble {
			opacity: 1;
		}
	}
</style>
