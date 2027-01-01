<script lang="ts">
	/*
	 * Under every page somebody published here: where a visitor says that it is
	 * spam, illegal or posing as somebody else. Only the path goes along: what
	 * follows it can hold the key of a share link.
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';

	let { class: className = '' }: { class?: string } = $props();

	// On an owner's own domain the portfolio is at `/` (portfolio-site-root.ts).
	const path = $derived(
		page.url?.pathname === '/' && page.params.slug
			? `/p/${encodeURIComponent(page.params.slug)}/portfolio`
			: (page.url?.pathname ?? '')
	);
	const query = $derived(`?page=${encodeURIComponent(path)}`);
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus the page it is about -->
<a href={resolve('/(site)/report') + query} rel="nofollow" class={className}>Report this page</a>
