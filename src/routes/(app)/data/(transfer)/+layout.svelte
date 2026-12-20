<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { faDownload, faFileImport, faExchangeAlt } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import TabNav from '../../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	// Search settings travel in the archive and have a card of their own on
	// each page; until 2026-12-20 they had two tabs of their own as well.
	const tabs = [
		{ label: 'Import', href: '/data/profile-import', icon: faFileImport },
		{ label: 'Export', href: '/data/profile-export', icon: faDownload }
	];

	function isTabActive(href: string): boolean {
		return page.url.pathname.startsWith(href);
	}
</script>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet header()}
		<SectionHeader title="Import & Export" icon={faExchangeAlt} />
	{/snippet}
	{@render children()}
</TabNav>
