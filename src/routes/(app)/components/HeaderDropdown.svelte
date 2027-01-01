<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { sidebarState, overlayState } from './sidebar-state.svelte';

	interface Props {
		trigger: Snippet<[{ isOpen: boolean }]>;
		children: Snippet;
		width?: string;
		onopen?: () => void;
		/** What the button opens, for a screen reader: the trigger is often only an icon. */
		label?: string;
	}

	let { trigger, children, width = 'w-64', onopen, label }: Props = $props();
	let isOpen = $state(false);
	let button: HTMLButtonElement;

	// Close on navigation
	$effect(() => {
		void page.url;
		untrack(() => close());
	});

	function toggle() {
		if (isOpen) {
			close();
		} else {
			// Close any other open overlay (other dropdown or sidebar)
			overlayState.onclose?.();
			sidebarState.mobileOpen = false;
			overlayState.onclose = close;
			isOpen = true;
			onopen?.();
		}
	}

	export function close() {
		if (!isOpen) return;
		isOpen = false;
		overlayState.onclose = null;
	}

	function closeOnEscape(event: KeyboardEvent) {
		if (!isOpen || event.key !== 'Escape' || event.defaultPrevented) return;
		close();
		button.focus();
	}
</script>

<svelte:window onkeydown={closeOnEscape} />

<div class="relative">
	<button
		bind:this={button}
		type="button"
		onclick={toggle}
		aria-label={label}
		aria-expanded={isOpen}
	>
		{@render trigger({ isOpen })}
	</button>

	{#if isOpen}
		<div
			class="fixed right-2 left-2 sm:absolute sm:!top-auto sm:right-0 sm:left-auto sm:mt-2 sm:w-max sm:min-{width} z-50 overflow-hidden rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] shadow-lg sm:max-w-sm"
			style:top="calc(65px + var(--imp-offset, 0px))"
		>
			{@render children()}
		</div>
	{/if}
</div>
