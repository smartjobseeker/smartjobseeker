<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import BlogShell from '#lib/components/PortfolioSite/BlogShell.svelte';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<BlogShell
	theme={data.blog.theme}
	slug={data.blog.slug}
	token={data.blog.token}
	identity={data.blog.identity}
>
	{@render children()}
</BlogShell>
