<script lang="ts">
	import LegalPage from '#lib/components/legal/LegalPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<LegalPage
	title="Terms of Service"
	description="The terms for using Smart Job Seeker: accounts, plans and payment, what you may do with it, and what we owe each other."
	html={data.html}
	draft={data.draft}
/>
