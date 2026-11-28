<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { faPalette, faImages, faShapes, faCubes } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import TabNav from '../../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	const tabs = [
		{ label: 'Brand', href: resolve('/(app)/admin/design'), icon: faShapes },
		{ label: 'Media', href: resolve('/(app)/admin/design/media'), icon: faImages },
		{ label: 'Components', href: resolve('/(app)/admin/design/components'), icon: faCubes }
	];

	// Brand is the index, so it matches only itself; the others own their subtree.
	function isTabActive(href: string): boolean {
		const path = page.url.pathname.replace(/\/$/, '');
		return href === tabs[0].href ? path === href : path.startsWith(href);
	}
</script>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet header()}
		<SectionHeader title="Design" icon={faPalette} />
	{/snippet}
	{@render children()}
</TabNav>
