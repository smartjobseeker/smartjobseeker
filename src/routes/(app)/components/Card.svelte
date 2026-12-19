<script lang="ts">
	import type { Snippet } from 'svelte';
	import { inTabPanel, setInTabPanel } from './card-context';

	interface Props {
		padding?: 'none' | 'sm' | 'md' | 'lg' | 'responsive';
		class?: string;
		children: Snippet;
	}

	let { padding = 'none', class: className = '', children }: Props = $props();

	const paddingMap: Record<string, string> = {
		none: '',
		sm: 'p-3',
		md: 'p-4',
		lg: 'p-6',
		responsive: 'p-4 sm:p-6'
	};

	// A section of a tabbed page is one part of the panel's box: no corners
	// and one line, its top, between it and what is above. On a phone it
	// spans the screen, out over the page's px-4, with its content lined up
	// with the page's. `tab-section` is what TabNav's panel styles. See
	// card-context.ts.
	const inPanel = inTabPanel();
	setInTabPanel(false);
	const sectionClass = $derived(
		'tab-section rounded-none border-x-0 border-b-0 max-sm:-mx-4' +
			(padding === 'none' ? '' : ' max-sm:px-4')
	);
</script>

<div
	class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] {paddingMap[
		padding
	]} {inPanel ? sectionClass : ''} {className}"
>
	{@render children()}
</div>
