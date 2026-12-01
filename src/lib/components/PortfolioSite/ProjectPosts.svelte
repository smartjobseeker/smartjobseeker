<script lang="ts">
	/**
	 * The posts about one project, under that project on the portfolio (sjs-ops
	 * planning/BLOG.md). Both layouts print it inside the project's own block;
	 * it takes its colours from there (`currentColor`, the frame's link colour).
	 */
	import type { PostLink } from '#lib/server/posts/public.ts';
	import { postHref } from './post-links';

	interface Props {
		posts: PostLink[] | undefined;
		/** The blog's address, with the visitor's query kept by the load. */
		blogHref: string | null;
	}

	let { posts, blogHref }: Props = $props();
</script>

{#if posts?.length && blogHref}
	<div class="project-posts">
		<p class="project-posts-label">Writing about this</p>
		<!-- Links built by the load from the site's own route, with the visitor's query. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<ul>
			{#each posts as post (post.slug)}
				<li lang={post.language ?? undefined}>
					<a href={postHref(blogHref, post.slug)}>{post.title}</a>
				</li>
			{/each}
		</ul>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
{/if}

<style>
	.project-posts {
		margin-top: 1rem;
	}
	.project-posts-label {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		opacity: 0.7;
		margin-bottom: 0.35rem;
	}
	.project-posts ul {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.project-posts a {
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
	}
</style>
