<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cardsFlushOnMobile, setCardsFlushOnMobile } from './card-context';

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

	// On a phone, a section of a tabbed page spans the screen: out over the
	// page's px-4, with no corners and one line, its top, between it and what
	// is above. Its content lines up with the page's. `tab-section` is what
	// TabNav's panel styles. See card-context.ts.
	const flush = cardsFlushOnMobile();
	setCardsFlushOnMobile(false);
	const flushClass = $derived(
		'tab-section max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0' +
			(padding === 'none' ? '' : ' max-sm:px-4')
	);
</script>

<div
	class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] {paddingMap[
		padding
	]} {flush ? flushClass : ''} {className}"
>
	{@render children()}
</div>
