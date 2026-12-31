<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { faBullhorn, faEnvelope, faInbox, faPaperPlane } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import TabNav from '../../components/TabNav.svelte';

	let { children }: { children: Snippet } = $props();

	// Received and sent mail are two directions of one thing, so they share a
	// sidebar link, with the messages to everyone that wait to be sent. The group
	// only gives them this layout; the URLs stay /admin/inbox and /admin/emails.
	const tabs = [
		{ label: 'Inbound', href: resolve('admin/inbox'), icon: faInbox },
		{ label: 'Sent', href: resolve('admin/emails'), icon: faPaperPlane },
		{ label: 'To everyone', href: resolve('admin/notices'), icon: faBullhorn }
	];

	function isTabActive(href: string): boolean {
		return page.url.pathname.replace(/\/$/, '') === href;
	}
</script>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet header()}
		<SectionHeader title="Email" icon={faEnvelope} />
	{/snippet}
	{@render children()}
</TabNav>
