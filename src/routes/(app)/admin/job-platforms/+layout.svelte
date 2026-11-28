<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { faBinoculars, faBriefcase, faRss } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import TabNav from '../../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	// One sidebar link for the platforms and the two things done to them: the
	// feeds behind the feed platforms, and discovering a new platform's search
	// form. The sidebar's grouping comment in Sidebar.svelte says why.
	const tabs = [
		{ label: 'Platforms', href: resolve('/(app)/admin/job-platforms'), icon: faBriefcase },
		{ label: 'Feeds', href: resolve('/(app)/admin/job-platforms/feeds'), icon: faRss },
		{
			label: 'Discovery',
			href: resolve('/(app)/admin/job-platforms/search-form-probe'),
			icon: faBinoculars
		}
	];

	// Feeds and Discovery own their subtrees; Platforms owns the rest, which
	// includes a platform's own page and the discovery runs started from it.
	function isTabActive(href: string): boolean {
		const path = page.url.pathname.replace(/\/$/, '');
		const owner = tabs.slice(1).find((t) => path.startsWith(t.href));
		return href === (owner ?? tabs[0]).href;
	}
</script>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet header()}
		<SectionHeader title="Job Platforms" icon={faBriefcase} />
	{/snippet}
	{@render children()}
</TabNav>
