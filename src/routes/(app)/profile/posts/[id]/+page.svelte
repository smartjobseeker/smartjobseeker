<script lang="ts">
	import { untrack } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faEye,
		faNewspaper,
		faTriangleExclamation
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import PostImages from './PostImages.svelte';
	import type { DeleteScope, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let post = $derived(data.post);
	let postId = $derived(data.post.id);
	let conversation = $derived(data.conversation);

	// The details form is seeded from the post and re-seeded when the server's
	// copy changes underneath it (an AI turn naming an unnamed post, a save),
	// the way the cheat sheet's title follows its row. Seeded once per value so
	// typing is never overwritten by a refresh that changed nothing.
	function seed() {
		const p = data.post;
		return {
			title: p.title,
			slug: p.slug,
			summary: p.summary ?? '',
			canonical_url: p.canonical_url ?? '',
			language: p.language ?? '',
			featured: p.featured,
			indexable: p.indexable,
			subject: p.work_experience_project_id
				? `role_project:${p.work_experience_project_id}`
				: p.side_project_id
					? `side_project:${p.side_project_id}`
					: p.work_experience_id
						? `role:${p.work_experience_id}`
						: p.story_id
							? `story:${p.story_id}`
							: ''
		};
	}
	let details = $state(untrack(seed));
	let seededFrom = untrack(() => JSON.stringify(seed()));
	$effect(() => {
		const next = seed();
		const key = JSON.stringify(next);
		if (key !== seededFrom) {
			seededFrom = key;
			details = next;
		}
	});

	let confirmDelete = $state(false);

	const LABELS: TurnLabels = {
		manual_edit: 'Your edit',
		ai_generation: 'AI drafted post',
		ai_advice: 'AI advice',
		ai_review: 'AI review',
		ai_revision: 'AI revised post',
		agent_revision: 'Connected app revised post',
		agent_draft: 'Connected app drafted post'
	};

	const LEAK_WORDS: Record<string, string> = {
		employer: 'Employer',
		project: 'Project',
		figure: 'Figure'
	};

	const publicHref = $derived(
		resolve('/p/[slug]/portfolio/blog/[post]', { slug: data.profileSlug, post: post.slug })
	);

	async function apiGenerate(
		mode: 'generate' | 'advice' | 'review' | 'auto',
		instructions?: string
	) {
		const res = await fetch(`/api/ai/posts/${postId}/generate`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ mode, ...(instructions ? { instructions } : {}) })
		});
		const result = await res.json();
		if (!result.success) throw new Error(result.message || 'Generation failed');
	}

	async function apiFollowup(
		text: string,
		updateContent: boolean,
		mode?: 'feedback' | 'review' | 'apply_advice',
		replaceVersionId?: number
	) {
		const res = await fetch(`/api/ai/posts/${postId}/followup`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				followupRequest: text,
				includeOriginalContext: true,
				updateContent,
				...(mode ? { mode } : {}),
				...(replaceVersionId ? { replaceVersionId } : {})
			})
		});
		const result = await res.json();
		if (!result.success) throw new Error(result.message || 'Follow-up failed');
	}

	async function postAction(action: string, fd: FormData) {
		const res = await fetch(`/profile/posts/${postId}?/${action}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: fd
		});
		const result = await res.json().catch(() => null);
		if (result?.type !== 'success') {
			throw new Error("That change couldn't be saved. Please try again.");
		}
	}

	async function apiSaveContent(content: string, deleteAfterVersionId?: number) {
		const fd = new FormData();
		fd.set('content', content);
		fd.set('source', 'manual_edit');
		if (deleteAfterVersionId) fd.set('deleteAfterVersionId', String(deleteAfterVersionId));
		await postAction('save', fd);
	}

	async function onGenerate(mode: 'generate' | 'advice' | 'auto', instructions?: string) {
		await apiGenerate(mode, instructions);
		await refreshAll();
	}

	async function onReview(content: string) {
		const latest = conversation.findLast((e) => e.content)?.content;
		if (content !== latest) {
			await apiSaveContent(content);
			await refreshAll();
		}
		if (post.ai_chat_id) {
			await apiFollowup(
				'Please review my post and give me concise feedback: what works, what is unclear, and anything I should not publish.',
				false,
				'review'
			);
		} else {
			await apiGenerate('review');
		}
		await refreshAll();
	}

	async function onSendFollowup(
		text: string,
		opts: { updateContent: boolean; replaceVersionId?: number; mode?: 'apply_advice' }
	) {
		await apiFollowup(text, opts.updateContent, opts.mode, opts.replaceVersionId);
		await refreshAll();
	}

	async function onSaveVersion(content: string, opts: { deleteAfterVersionId?: number }) {
		await apiSaveContent(content, opts.deleteAfterVersionId);
		await refreshAll();
	}

	async function onApplyVersion(content: string) {
		const fd = new FormData();
		fd.set('content', content);
		await postAction('applyVersion', fd);
		await refreshAll();
	}

	async function onDelete(versionId: number, scope: DeleteScope) {
		const fd = new FormData();
		fd.set('versionId', String(versionId));
		fd.set('scope', scope);
		await postAction('deleteEntry', fd);
		await refreshAll();
	}

	function refreshAfter() {
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			await refreshAll();
		};
	}
</script>

<svelte:head>
	<title>{post.title} - Posts - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
	<a
		href={resolve('/(app)/profile/posts')}
		class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" /> All posts
	</a>

	<div class="flex items-center gap-3">
		<FontAwesomeIcon icon={faNewspaper} class="h-6 w-6 text-[var(--dash-primary)]" />
		<h2 class="text-xl font-bold text-[var(--dash-text)]">{post.title}</h2>
		<span
			class="rounded-full px-2 py-0.5 text-xs {post.status === 'published'
				? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
				: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)]'}"
		>
			{post.status === 'published'
				? 'Published'
				: post.status === 'unpublished'
					? 'Unpublished'
					: 'Draft'}
		</span>
	</div>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	{#if post.takedown_reason}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm font-medium text-[var(--dash-error)]">
				This post was taken off your blog after a report.
			</p>
			<p class="mt-1 text-sm text-[var(--dash-error)]">Reason: {post.takedown_reason}</p>
			<p class="mt-1 text-xs text-[var(--dash-error)]">
				Edit it to address the reason, then publish it again.
			</p>
		</div>
	{/if}

	<!-- Publishing -->
	<Card padding="md">
		<div class="flex flex-wrap items-center gap-2">
			<a
				href={publicHref}
				target="_blank"
				rel="noopener"
				class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] hover:border-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faEye} class="h-3.5 w-3.5" />
				{post.status === 'published' ? 'Open the post' : 'Preview as a reader'}
			</a>
			{#if post.status === 'published'}
				<form method="POST" action="?/unpublish" use:enhance={refreshAfter}>
					<button
						type="submit"
						class="rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] hover:border-[var(--dash-error)]"
					>
						Unpublish
					</button>
				</form>
			{:else}
				<form method="POST" action="?/publish" use:enhance={refreshAfter}>
					<button
						type="submit"
						disabled={!post.content}
						class="rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm text-white hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						Publish
					</button>
				</form>
			{/if}
			<button
				type="button"
				onclick={() => (confirmDelete = true)}
				class="ml-auto rounded-lg px-3 py-2 text-sm text-[var(--dash-error)] hover:bg-[var(--dash-error-light)]"
			>
				Delete
			</button>
		</div>
		{#if !data.portfolioPublished}
			<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
				Your portfolio site is not published yet, so a published post is only visible to you and to
				people you send a portfolio link.
			</p>
		{/if}

		{#if data.leaks.length > 0}
			<div
				class="mt-4 rounded-md border border-[var(--dash-warning)] bg-[var(--dash-warning-light)] p-3"
			>
				<p class="flex items-center gap-1.5 text-sm font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon
						icon={faTriangleExclamation}
						class="h-3.5 w-3.5 text-[var(--dash-warning)]"
					/>
					Check before you publish
				</p>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
					The post names these. Fine if they are public; take them out if they were only yours to
					know.
				</p>
				<ul class="mt-2 space-y-1">
					{#each data.leaks as leak (`${leak.kind}:${leak.match}`)}
						<li class="text-xs text-[var(--dash-text)]">
							<span class="font-medium">{LEAK_WORDS[leak.kind]}: {leak.match}</span>
							<span class="text-[var(--dash-text-secondary)]"> · {leak.context}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if data.hiddenImages.length > 0}
			<div
				class="mt-4 rounded-md border border-[var(--dash-warning)] bg-[var(--dash-warning-light)] p-3"
			>
				<p class="flex items-center gap-1.5 text-sm font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon
						icon={faTriangleExclamation}
						class="h-3.5 w-3.5 text-[var(--dash-warning)]"
					/>
					{data.hiddenImages.length === 1
						? "A picture readers won't see"
						: `${data.hiddenImages.length} pictures readers won't see`}
				</p>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
					The text links a picture that isn't one of this post's pictures. Add it under Pictures in
					the post and paste the line that copies.
				</p>
			</div>
		{/if}
	</Card>

	<!-- Details -->
	<Card padding="md">
		<form method="POST" action="?/saveDetails" use:enhance={refreshAfter} class="space-y-4">
			<div>
				<label
					for="post-title"
					class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
				>
					Title
				</label>
				<input
					id="post-title"
					name="title"
					bind:value={details.title}
					required
					maxlength="255"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
			<div>
				<label
					for="post-slug"
					class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
				>
					Address
				</label>
				<div class="flex items-center gap-1 text-sm text-[var(--dash-text-secondary)]">
					<span class="whitespace-nowrap">…/portfolio/blog/</span>
					<input
						id="post-slug"
						name="slug"
						bind:value={details.slug}
						required
						maxlength="80"
						pattern="[a-z0-9]+(-[a-z0-9]+)*"
						class="flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
			</div>
			<div>
				<label
					for="post-summary"
					class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
				>
					Summary
				</label>
				<textarea
					id="post-summary"
					name="summary"
					bind:value={details.summary}
					rows="2"
					maxlength="500"
					placeholder="One or two sentences for the blog's listing, the feed and search results."
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				></textarea>
			</div>
			<div>
				<label
					for="post-subject"
					class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
				>
					About
				</label>
				<select
					id="post-subject"
					name="subject"
					bind:value={details.subject}
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				>
					<option value="">Nothing in particular</option>
					{#if data.subjects.roleProjects.length}
						<optgroup label="Projects at a role">
							{#each data.subjects.roleProjects as s (s.id)}
								<option value={`role_project:${s.id}`}>{s.label}</option>
							{/each}
						</optgroup>
					{/if}
					{#if data.subjects.sideProjects.length}
						<optgroup label="Side projects">
							{#each data.subjects.sideProjects as s (s.id)}
								<option value={`side_project:${s.id}`}>{s.label}</option>
							{/each}
						</optgroup>
					{/if}
					{#if data.subjects.roles.length}
						<optgroup label="Roles">
							{#each data.subjects.roles as s (s.id)}
								<option value={`role:${s.id}`}>{s.label}</option>
							{/each}
						</optgroup>
					{/if}
					{#if data.subjects.stories.length}
						<optgroup label="STAR stories">
							{#each data.subjects.stories as s (s.id)}
								<option value={`story:${s.id}`}>{s.label}</option>
							{/each}
						</optgroup>
					{/if}
				</select>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
					The portfolio lists the post with the project it is about, and the AI editor reads what
					you wrote about it there.
				</p>
			</div>
			<div class="grid gap-4 sm:grid-cols-2">
				<div>
					<label
						for="post-language"
						class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
					>
						Language
					</label>
					<input
						id="post-language"
						name="language"
						bind:value={details.language}
						maxlength="10"
						placeholder="Your profile's"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
				<div>
					<label
						for="post-canonical"
						class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
					>
						First published at
					</label>
					<input
						id="post-canonical"
						name="canonical_url"
						type="url"
						bind:value={details.canonical_url}
						placeholder="https://… if it appeared elsewhere first"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
			</div>
			<label class="flex items-start gap-2 text-sm text-[var(--dash-text)]">
				<input type="checkbox" name="featured" bind:checked={details.featured} class="mt-1" />
				<span>
					Feature on the portfolio home
					<span class="block text-xs text-[var(--dash-text-secondary)]">
						Featured posts show first on the site's front page.
					</span>
				</span>
			</label>
			<label class="flex items-start gap-2 text-sm text-[var(--dash-text)]">
				{#if data.canIndex}
					<input type="checkbox" name="indexable" bind:checked={details.indexable} class="mt-1" />
				{:else}
					<!-- Kept as it is while the plan does not allow indexing, so paying
					     again restores the choice. -->
					<input type="hidden" name="indexable" value={details.indexable ? 'on' : ''} />
					<input type="checkbox" checked={false} disabled class="mt-1" />
				{/if}
				<span>
					Let search engines index it
					<span class="block text-xs text-[var(--dash-text-secondary)]">
						{#if data.canIndex}
							Off by default. Every post can be read by anyone with the link; this decides whether
							Google and others may list it.
						{:else}
							Search indexing comes with a paid plan. Your posts are public to anyone with the link,
							and kept out of search results.
						{/if}
					</span>
				</span>
			</label>
			<button
				type="submit"
				class="rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm text-white hover:bg-[var(--dash-primary-hover)]"
			>
				Save details
			</button>
			{#if form && 'saved' in form && form.saved === 'details'}
				<span class="ml-2 text-sm text-[var(--dash-success)]">Saved</span>
			{/if}
		</form>
	</Card>

	<!-- Cover -->
	<Card padding="md">
		<p class="mb-2 text-sm font-medium text-[var(--dash-text-secondary)]">Cover image</p>
		<MediaUpload
			entityType="post"
			entityId={post.id}
			field="cover"
			currentUrl={post.coverUrl}
			label="Upload a cover"
			onUpload={() => refreshAll()}
			onDelete={() => refreshAll()}
		/>
	</Card>

	<Card padding="md">
		<PostImages images={data.images} />
	</Card>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		Write the post below, or tell the AI what it is about and let it shape your notes. It works from
		what you give it: your draft, your notes, the story or project the post is about. It will ask
		rather than make things up.
	</p>

	<ConversationTimeline
		{conversation}
		aiChatId={post.ai_chat_id}
		placeholder="Write or paste your post here. Markdown works."
		labels={LABELS}
		{onGenerate}
		{onReview}
		{onSendFollowup}
		{onSaveVersion}
		{onApplyVersion}
		{onDelete}
		autoMode={true}
		currentContent={post.content}
		applyNoun="post"
		generating={data.generating}
	/>
</div>

<ConfirmModal
	isOpen={confirmDelete}
	title="Delete this post?"
	message="The post and all its versions are deleted. This cannot be undone."
	confirmLabel="Delete"
	onConfirm={async () => {
		confirmDelete = false;
		const res = await fetch(`/profile/posts/${postId}?/delete`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: new FormData()
		});
		const result = await res.json().catch(() => null);
		if (result?.type === 'redirect') await goto(resolve('/(app)/profile/posts'));
	}}
	onCancel={() => (confirmDelete = false)}
/>
