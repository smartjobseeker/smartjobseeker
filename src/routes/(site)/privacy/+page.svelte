<script lang="ts">
	import LegalPage from '#lib/components/legal/LegalPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<LegalPage
	title="Privacy Policy"
	description="What Smart Job Seeker stores about you, who else sees it, how long it is kept, and how to get it back or have it deleted."
	html={data.html}
	draft={data.draft}
/>
