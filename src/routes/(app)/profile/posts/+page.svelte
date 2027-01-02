<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faNewspaper,
		faPlus,
		faStar,
		faTriangleExclamation
	} from '@fortawesome/free-solid-svg-icons';
	import { reloadOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import Card from '../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let newTitle = $state('');

	reloadOnAppliedChange();

	const STATUS_LABELS: Record<string, string> = {
		draft: 'Draft',
		published: 'Published',
		unpublished: 'Unpublished'
	};

	function formatDate(value: Date | string | null): string {
		if (!value) return '';
		return new Date(value).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}
</script>

<svelte:head>
	<title>Portfolio Blog - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
	<div class="flex items-center gap-3">
		<FontAwesomeIcon icon={faNewspaper} class="h-6 w-6 text-[var(--dash-primary)]" />
		<h2 class="text-xl font-bold text-[var(--dash-text)]">Portfolio Blog</h2>
	</div>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		Write about projects you did and ideas you have. A published post shows on your portfolio site's
		blog, next to your career, and every post, draft or not, is something the AI can draw on when it
		writes a letter or an answer for you.
		{#if data.portfolioPublished}
			<a
				href={resolve('/p/[slug]/portfolio/blog', { slug: data.profileSlug })}
				target="_blank"
				rel="noopener"
				class="text-[var(--dash-primary)] underline"
			>
				Open your blog
			</a>.
		{:else}
			Publish your portfolio site under Profile → Portfolio Site to give the blog an address.
		{/if}
	</p>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<Card padding="md">
		<form method="POST" action="?/create" use:enhance class="flex items-end gap-2">
			<div class="flex-1">
				<label
					for="new-post-title"
					class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
				>
					New post
				</label>
				<input
					id="new-post-title"
					name="title"
					bind:value={newTitle}
					placeholder="What is it about?"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
			<button
				type="submit"
				class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" /> Start a draft
			</button>
		</form>
		<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
			Or start from a STAR story: open it on the Stories tab of its role under Profile Data,
			Experience, and choose "Write a post from this story".
		</p>
	</Card>

	{#if data.posts.length === 0}
		<p class="text-sm text-[var(--dash-text-secondary)]">No posts yet.</p>
	{:else}
		<ul class="space-y-2">
			{#each data.posts as post (post.id)}
				<li>
					<a
						href={resolve('/(app)/profile/posts/[id]', { id: String(post.id) })}
						class="block rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 transition-colors hover:border-[var(--dash-primary)]"
					>
						<div class="flex items-center gap-2">
							<span class="font-medium text-[var(--dash-text)]">{post.title}</span>
							{#if post.featured}
								<FontAwesomeIcon
									icon={faStar}
									class="h-3 w-3 text-[var(--dash-warning)]"
									title="Featured on the portfolio home"
								/>
							{/if}
							<span
								class="ml-auto rounded-full px-2 py-0.5 text-xs {post.status === 'published'
									? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
									: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)]'}"
							>
								{STATUS_LABELS[post.status] ?? post.status}
							</span>
						</div>
						{#if post.takenDown}
							<p class="mt-1 flex items-center gap-1.5 text-xs text-[var(--dash-error)]">
								<FontAwesomeIcon icon={faTriangleExclamation} class="h-3 w-3" /> Taken down after a report.
								Open it to see why.
							</p>
						{/if}
						{#if post.summary}
							<p class="mt-1 line-clamp-2 text-sm text-[var(--dash-text-secondary)]">
								{post.summary}
							</p>
						{/if}
						<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
							{post.publishedAt
								? `Published ${formatDate(post.publishedAt)}`
								: `Edited ${formatDate(post.updatedAt)}`}
						</p>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>
