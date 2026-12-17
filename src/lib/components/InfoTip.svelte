<script lang="ts">
	/**
	 * An info icon that holds a card's explanation, so the card opens with its
	 * content rather than a paragraph about it.
	 *
	 * It shows on hover, and a click (or a tap, or Enter) pins it open until a
	 * click outside or Escape. Click, not focus, decides the pinned state: a
	 * focused button would otherwise keep the text up after the click that was
	 * meant to close it. The text can hold a link, so it stays a popover with a
	 * gap the pointer can cross, not a tooltip that vanishes on the way.
	 */
	import type { Snippet } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleInfo } from '@fortawesome/free-solid-svg-icons';

	let {
		label = 'More about this',
		children
	}: {
		/** The button's accessible name. */
		label?: string;
		children: Snippet;
	} = $props();

	const id = $props.id();
	let open = $state(false);
	let root = $state<HTMLElement>();
</script>

<svelte:window
	onpointerdown={(e) => {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}}
	onkeydown={(e) => {
		if (open && e.key === 'Escape') open = false;
	}}
/>

<div bind:this={root} class="group relative inline-flex">
	<button
		type="button"
		aria-label={label}
		aria-expanded={open}
		aria-controls={id}
		onclick={() => (open = !open)}
		class="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)] {open
			? 'text-[var(--dash-primary)]'
			: ''}"
	>
		<FontAwesomeIcon icon={faCircleInfo} class="h-3.5 w-3.5" />
	</button>
	<div
		{id}
		class="absolute top-full left-0 z-30 pt-1 {open ? 'block' : 'hidden group-hover:block'}"
	>
		<div
			class="w-80 max-w-[80vw] space-y-2 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 text-xs leading-relaxed font-normal text-[var(--dash-text-secondary)] shadow-lg"
		>
			{@render children()}
		</div>
	</div>
</div>
