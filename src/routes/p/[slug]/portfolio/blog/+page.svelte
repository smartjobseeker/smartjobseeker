<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';

	let { data }: { data: PageData } = $props();

	const query = $derived(data.blog.token ? `?t=${encodeURIComponent(data.blog.token)}` : '');
	const name = $derived(data.blog.identity.name);

	function formatDate(value: Date | string | null): string {
		if (!value) return '';
		return new Date(value).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	}
</script>

<svelte:head>
	<title>{name ? `Blog - ${name}` : 'Blog'}</title>
	<meta name="robots" content={data.robots} />
	<link rel="canonical" href={data.canonicalUrl} />
	<meta property="og:type" content="website" />
	<meta property="og:title" content={name ? `Blog - ${name}` : 'Blog'} />
</svelte:head>

<h1 class="mb-8 text-3xl font-bold">Blog</h1>

{#if data.posts.length === 0}
	<p class="opacity-75">Nothing published yet.</p>
{:else}
	<ul class="space-y-10">
		{#each data.posts as post (post.id)}
			<li lang={post.language ?? undefined}>
				<!-- Resolved, plus the visitor's share token. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={resolve('/p/[slug]/portfolio/blog/[post]', {
						slug: data.blog.slug,
						post: post.slug
					}) + query}
					class="group block"
				>
					{#if post.coverUrl}
						<img
							src={post.coverUrl}
							alt=""
							loading="lazy"
							class="mb-4 aspect-[1200/630] w-full rounded-md object-cover"
						/>
					{/if}
					<h2 class="text-xl font-semibold group-hover:underline">{post.title}</h2>
					<p class="mt-1 text-sm opacity-70">
						{formatDate(post.publishedAt)}{#if post.subject}
							· {post.subject}{/if}
					</p>
					{#if post.summary}
						<p class="mt-2">{post.summary}</p>
					{/if}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
{/if}
