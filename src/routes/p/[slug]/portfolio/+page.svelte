<script lang="ts">
	import type { PageData } from './$types';
	import PortfolioSite from '#lib/components/PortfolioSite/PortfolioSite.svelte';
	import ShowcaseSite from '#lib/components/PortfolioSite/showcase/ShowcaseSite.svelte';
	import { themeLayout } from '#lib/portfolio-themes.ts';

	let { data }: { data: PageData } = $props();
</script>

{#if themeLayout(data.theme.config) === 'showcase'}
	<ShowcaseSite
		profile={data.profile}
		theme={data.theme}
		versionId={data.versionId}
		contact={data.contact}
		business={data.business}
		accessToken={data.accessToken}
		page={data.page}
		homeHref={data.homeHref}
		cvHref={data.cvHref}
		seo={data.seo}
		posts={data.posts}
		blogHref={data.blogHref}
		projectPosts={data.projectPosts}
	/>
{:else}
	<PortfolioSite
		profile={data.profile}
		theme={data.theme}
		versionId={data.versionId}
		seo={data.seo}
		posts={data.posts}
		blogHref={data.blogHref}
		projectPosts={data.projectPosts}
	/>
{/if}
