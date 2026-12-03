<script lang="ts">
	/*
	 * A public page's title and description, once, for the tab, the search
	 * result and the link preview. The canonical link, the preview image and
	 * the noindex rule are the site layout's, since they are the same question
	 * for every page.
	 */
	interface Props {
		/** The page's own name. Leave out on the front page, which is the site. */
		title?: string;
		description: string;
	}

	let { title, description }: Props = $props();

	let fullTitle = $derived(title ? `${title} - Smart Job Seeker` : 'Smart Job Seeker');
</script>

<svelte:head>
	<title>{fullTitle}</title>
	<meta name="description" content={description} />
	<meta property="og:title" content={fullTitle} />
	<meta property="og:description" content={description} />
</svelte:head>
