<script lang="ts">
	// A portfolio link never renders here: its load sends it on to the site.
	import type { PageData } from './$types';
	import PublicDocument from '#lib/components/PublicDocument/PublicDocument.svelte';

	let { data }: { data: PageData } = $props();
</script>

<PublicDocument
	profile={data.profile}
	type={data.format}
	versionId={data.versionId}
	locale={data.locale}
/>
