<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import ExternalLink from '#lib/components/ExternalLink.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const post = $derived(data.post);
	const name = $derived(data.blog.identity.name);
	let reportOpen = $state(false);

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
	<title>{name ? `${post.title} - ${name}` : post.title}</title>
	<meta name="robots" content={data.robots} />
	<link rel="canonical" href={data.canonicalUrl} />
	{#if post.summary}
		<meta name="description" content={post.summary} />
		<meta property="og:description" content={post.summary} />
	{/if}
	<meta property="og:type" content="article" />
	<meta property="og:title" content={post.title} />
	<meta property="og:url" content={data.canonicalUrl} />
	{#if data.ogImage}
		<meta property="og:image" content={data.ogImage} />
		<meta name="twitter:card" content="summary_large_image" />
	{/if}
	{#if post.publishedAt}
		<meta property="article:published_time" content={new Date(post.publishedAt).toISOString()} />
	{/if}
</svelte:head>

{#if post.preview}
	<p class="preview-note mb-6 rounded-md px-4 py-3 text-sm">
		A preview: this post is not published, so only you can see it.
	</p>
{/if}

<article lang={post.language ?? undefined}>
	<header class="mb-8">
		<h1 class="text-3xl leading-tight font-bold">{post.title}</h1>
		<p class="mt-2 text-sm opacity-70">
			{#if post.publishedAt}{formatDate(post.publishedAt)}{/if}{#if post.subject}
				· {post.subject}{/if}
		</p>
		{#if post.coverUrl}
			<img
				src={post.coverUrl}
				alt=""
				class="mt-6 aspect-[1200/630] w-full rounded-md object-cover"
			/>
		{/if}
	</header>

	<!-- eslint-disable-next-line svelte/no-at-html-tags -- renderPostMarkdown escapes raw HTML, allowlists link schemes and admits only our own renditions as images -->
	<div class="post-body">{@html post.html}</div>

	{#if post.canonicalUrl}
		<p class="mt-8 text-sm opacity-70">
			First published at <ExternalLink
				href={post.canonicalUrl}
				target="_self"
				rel="ugc nofollow noopener"
				class="underline"
			>
				{new URL(post.canonicalUrl).hostname}
			</ExternalLink>.
		</p>
	{/if}
</article>

<aside class="mt-16 border-t pt-6 text-sm opacity-80" style="border-color: var(--pf-line)">
	{#if form && 'reported' in form && form.reported}
		<p>Thank you. The report has been sent and will be looked at.</p>
	{:else if !reportOpen}
		<button type="button" class="underline" onclick={() => (reportOpen = true)}>
			Report this post
		</button>
	{:else}
		<form
			method="POST"
			action={`?/report${data.blog.token ? `&t=${encodeURIComponent(data.blog.token)}` : ''}`}
			use:enhance
			class="space-y-3"
		>
			<p class="font-medium">Report this post</p>
			<p class="opacity-75">
				Tell us what is wrong with it: spam, something illegal, or someone else's content. We read
				every report.
			</p>
			<label class="block">
				<span class="mb-1 block">What is wrong</span>
				<textarea
					name="reason"
					required
					minlength="5"
					maxlength="2000"
					rows="3"
					class="report-input w-full rounded-md px-3 py-2"></textarea>
			</label>
			<label class="block">
				<span class="mb-1 block">Your email, if you would like an answer (optional)</span>
				<input
					name="email"
					type="email"
					maxlength="255"
					class="report-input w-full rounded-md px-3 py-2"
				/>
			</label>
			<!-- Hidden from people; a bot fills it in. -->
			<input
				name="website"
				tabindex="-1"
				autocomplete="off"
				aria-hidden="true"
				class="absolute -left-[9999px] h-0 w-0 opacity-0"
			/>
			{#if form && 'reportError' in form && form.reportError}
				<p class="report-error">{form.reportError}</p>
			{/if}
			<button type="submit" class="report-submit rounded-md px-3 py-2">Send report</button>
		</form>
	{/if}
</aside>

<style>
	.post-body {
		font-size: 1.0625rem;
		line-height: 1.75;
	}
	.post-body :global(p),
	.post-body :global(ul),
	.post-body :global(ol),
	.post-body :global(pre),
	.post-body :global(blockquote) {
		margin: 0 0 1.25em;
	}
	.post-body :global(h2) {
		font-size: 1.5rem;
		font-weight: 650;
		margin: 2em 0 0.6em;
	}
	.post-body :global(h3),
	.post-body :global(h4) {
		font-size: 1.2rem;
		font-weight: 650;
		margin: 1.6em 0 0.5em;
	}
	.post-body :global(ul) {
		list-style: disc;
		padding-left: 1.5em;
	}
	.post-body :global(ol) {
		list-style: decimal;
		padding-left: 1.5em;
	}
	.post-body :global(a) {
		color: var(--pf-accent-text);
		text-decoration: underline;
	}
	.post-body :global(blockquote) {
		border-left: 3px solid var(--pf-line);
		padding-left: 1em;
		opacity: 0.85;
	}
	.post-body :global(code) {
		font-size: 0.9em;
		background: var(--pf-surface);
		padding: 0.1em 0.3em;
		border-radius: 3px;
	}
	.post-body :global(pre) {
		background: var(--pf-surface);
		padding: 1em;
		border-radius: 6px;
		overflow-x: auto;
	}
	.post-body :global(pre code) {
		background: none;
		padding: 0;
	}
	.post-body :global(img) {
		max-width: 100%;
		border-radius: 6px;
	}
	.preview-note {
		background: var(--pf-surface);
		border: 1px solid var(--pf-line);
	}
	.report-input {
		background: var(--pf-surface);
		border: 1px solid var(--pf-line);
		color: var(--pf-text);
	}
	.report-submit {
		background: var(--pf-bright);
		color: #fff;
	}
	.report-error {
		color: #c0392b;
	}
</style>
