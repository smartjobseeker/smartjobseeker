<script lang="ts">
	import type { PageData } from './$types';
	import PublicDocument from '#lib/components/PublicDocument/PublicDocument.svelte';

	let { data }: { data: PageData } = $props();
</script>

<PublicDocument
	profile={data.profile}
	template={data.template}
	type={data.document}
	versionId={data.versionId}
	locale={data.locale}
/>
