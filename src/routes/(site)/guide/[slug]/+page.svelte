<script lang="ts">
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();
</script>

<SiteSeo title={`${data.title} (Guide)`} description={data.description} />

<!-- Trusted, authored markdown rendered to HTML in the load function. -->
<!-- Repo-authored markdown from src/lib/guide/*.md, rendered in +page.ts. The -->
<!-- content ships in the repo; nothing user-supplied reaches it. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
{@html data.html}
