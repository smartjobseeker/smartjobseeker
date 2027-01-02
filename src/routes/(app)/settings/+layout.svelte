<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { faCog, faFileContract, faUserGear, faUsers } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../profile/components/SectionHeader.svelte';
	import TabNav from '../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	const tabs = [
		{ label: 'General', href: '/settings', icon: faUserGear },
		{ label: 'Profiles', href: '/settings/profiles', icon: faUsers },
		{ label: 'Terms & Privacy', href: '/settings/legal', icon: faFileContract }
	];
</script>

<TabNav {tabs} isActive={(href) => page.url.pathname === href} inset>
	{#snippet header()}
		<SectionHeader
			title="Account Settings"
			icon={faCog}
			badge={page.url.pathname === '/settings' ? 'For all your profiles' : undefined}
		/>
	{/snippet}
	{@render children()}
</TabNav>
