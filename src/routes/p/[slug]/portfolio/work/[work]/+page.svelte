<script lang="ts">
	import type { PageData } from './$types';
	import ShowcaseSite from '#lib/components/PortfolioSite/showcase/ShowcaseSite.svelte';

	let { data }: { data: PageData } = $props();
</script>

<!-- The site's own frame (colours, scheme, contact and footer), with the one story in place of its sections. -->
<ShowcaseSite
	profile={data.profile}
	theme={data.theme}
	versionId={data.versionId}
	contact={data.contact}
	business={data.business}
	accessToken={data.accessToken}
	page="home"
	homeHref={data.homeHref}
	cvHref={data.cvHref}
	work={data.work}
	workIndexable={data.indexable}
	backHref={data.backHref}
/>
