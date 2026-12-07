<script lang="ts">
	import type { PageData } from './$types';
	import CompleteProfile from '#lib/components/CompleteProfile/CompleteProfile.svelte';

	let { data }: { data: PageData } = $props();
</script>

<CompleteProfile document={data.document} />
