<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import {
		faChartBar,
		faDesktop,
		faDownload,
		faEnvelope,
		faPlus,
		faRobot,
		faSliders
	} from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import TabNav from '../../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	// Everything here is how jobs get in. Job Preferences and Top Matches by Email keep
	// their paths under /jobs/import, but they are what happens to jobs once in,
	// so each is its own sidebar item and shows here without the tabs.
	const tabs = [
		{ label: 'Add Jobs', href: '/jobs/import/add', icon: faPlus },
		{ label: 'Import Tasks', href: '/jobs/import/tasks', icon: faDownload },
		{ label: 'Match Progress', href: '/jobs/import/progress', icon: faChartBar },
		{ label: 'My Devices', href: '/jobs/import/devices', icon: faDesktop }
	];

	const standalone: { href: string; title: string; icon: IconDefinition }[] = [
		{ href: '/jobs/import/config', title: 'Job Preferences', icon: faSliders },
		{ href: '/jobs/import/notifications', title: 'Top Matches by Email', icon: faEnvelope }
	];

	let ownPage = $derived(standalone.find((p) => page.url.pathname.startsWith(p.href)));

	function isTabActive(href: string): boolean {
		return page.url.pathname.startsWith(href);
	}
</script>

{#if ownPage}
	<SectionHeader title={ownPage.title} icon={ownPage.icon} />
	<div class="mt-6">
		{@render children()}
	</div>
{:else}
	<TabNav {tabs} isActive={isTabActive} inset>
		{#snippet header()}
			<SectionHeader title="Job Import" icon={faRobot} />
		{/snippet}
		{@render children()}
	</TabNav>
{/if}
