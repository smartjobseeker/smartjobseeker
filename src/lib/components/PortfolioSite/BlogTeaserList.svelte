<script lang="ts">
	/**
	 * The portfolio home's Writing section: the blog's featured posts first,
	 * then the latest, and the way to the rest. Both layouts print it inside
	 * their own section frame; it takes its colours from the frame
	 * (`currentColor`, and the link colour the frame sets).
	 */
	import type { PostTeaser } from '#lib/server/posts/public.ts';

	interface Props {
		posts: PostTeaser[];
		/** The blog's address, with the visitor's query kept by the load. */
		blogHref: string;
	}

	let { posts, blogHref }: Props = $props();

	function postHref(slug: string): string {
		const [path, query] = blogHref.split('?');
		return `${path}/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`;
	}

	function formatDate(value: Date | string | null): string {
		if (!value) return '';
		return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
	}
</script>

<!-- Links built by the load from the site's own route, with the visitor's query. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<ul class="teasers">
	{#each posts as post (post.id)}
		<li lang={post.language ?? undefined}>
			<a href={postHref(post.slug)} class="teaser-title">{post.title}</a>
			<p class="teaser-meta">{formatDate(post.publishedAt)}</p>
			{#if post.summary}<p class="teaser-summary">{post.summary}</p>{/if}
		</li>
	{/each}
</ul>
<p class="teaser-more"><a href={blogHref}>All posts →</a></p>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	.teasers {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}
	.teaser-title {
		font-size: 1.125rem;
		font-weight: 600;
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
	}
	.teaser-meta {
		font-size: 0.875rem;
		opacity: 0.7;
		margin-top: 0.15rem;
	}
	.teaser-summary {
		margin-top: 0.35rem;
		line-height: 1.6;
	}
	.teaser-more {
		margin-top: 1.5rem;
		font-weight: 600;
	}
</style>
