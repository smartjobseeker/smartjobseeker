<script lang="ts">
	/**
	 * Tells the browser's router where `/` goes on the owner's own domain, for a
	 * theme with a `siteUrl` (see #lib/portfolio-site-root.ts and src/hooks.ts).
	 */
	import { SITE_ROOT_META, siteRootFor } from '#lib/portfolio-site-root.ts';

	let { siteUrl, slug }: { siteUrl: unknown; slug: string | null | undefined } = $props();

	const site = $derived(siteRootFor(siteUrl, slug ?? ''));
</script>

<svelte:head>
	{#if site}
		<meta name={SITE_ROOT_META} content="{site.root} {site.host}" />
	{/if}
</svelte:head>
