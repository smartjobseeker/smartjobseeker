<script lang="ts">
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBook, faCode, faBriefcase, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import EmptyState from '../../components/EmptyState.svelte';
	import ItemCard from '../../components/ItemCard.svelte';
	import EntryMeta from '../../components/EntryMeta.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import { storyCategoryLabel } from '#lib/interview/story-categories.ts';

	let { data }: { data: PageData } = $props();

	let errorMessage = $state('');

	// --- Category filter ---
	// Offered from what the stories carry, not from the fixed list, so a
	// category nobody used is not a filter that shows nothing.
	let category = $state('');
	let categories = $derived.by(() => {
		const seen: string[] = [];
		for (const group of data.groups) {
			for (const story of group.stories) {
				if (story.category && !seen.includes(story.category)) seen.push(story.category);
			}
		}
		return seen.sort((a, b) => storyCategoryLabel(a).localeCompare(storyCategoryLabel(b)));
	});
	// A filter whose last story went away (deleted, recategorised) falls back to all.
	let activeCategory = $derived(categories.includes(category) ? category : '');
	let shownGroups = $derived(
		activeCategory
			? data.groups
					.map((g) => ({ ...g, stories: g.stories.filter((s) => s.category === activeCategory) }))
					.filter((g) => g.stories.length > 0)
			: data.groups
	);
	let storyCount = $derived(data.groups.reduce((n, g) => n + g.stories.length, 0));

	// --- Adding: an unlinked story, opened at once. The editor files it. ---
	let creating = $state(false);
	async function addStory() {
		if (creating) return;
		creating = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/interview-stories', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, title: 'New story' })
			});
			const result = await response.json().catch(() => null);
			if (response.ok && result?.story?.id) {
				await goto(resolve('/(app)/profile/(data)/stories/[id]', { id: String(result.story.id) }));
			} else {
				errorMessage = result?.message || result?.error || "Couldn't start a story";
			}
		} catch {
			errorMessage = "Couldn't start a story";
		} finally {
			creating = false;
		}
	}

	// --- Deleting ---
	let deleteId = $state<number | null>(null);
	async function deleteStory() {
		if (deleteId === null) return;
		errorMessage = '';
		try {
			const response = await fetch('/api/interview-stories', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, id: deleteId })
			});
			if (!response.ok) {
				const err = await response.json().catch(() => ({}));
				errorMessage = err.message || err.error || 'Failed to delete story';
				return;
			}
			deleteId = null;
			await refreshAll();
		} catch {
			errorMessage = 'Failed to delete story';
		}
	}
</script>

<svelte:head>
	<title>Stories - Smart Job Seeker</title>
</svelte:head>

{#snippet addButton()}
	<button
		type="button"
		onclick={addStory}
		disabled={creating}
		class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] p-3 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60 sm:px-4 sm:py-2"
	>
		<FontAwesomeIcon icon={faPlus} class="h-5 w-5 sm:h-4 sm:w-4" />
		<span class="hidden sm:inline">Add story</span>
	</button>
{/snippet}

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<div class="flex items-center gap-3">
			<FontAwesomeIcon icon={faBook} class="h-7 w-7 text-[var(--dash-primary)]" />
			<h2 class="text-2xl font-bold text-[var(--dash-text)]">Stories</h2>
		</div>
		{#if storyCount > 0}
			{@render addButton()}
		{/if}
	</div>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		Interview stories in STAR form (situation, task, action, result), for behavioural questions.
		Each can be about a role, a project or a side project, and shows on that page too. They never
		print on a CV.
	</p>

	{#if categories.length > 1}
		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={() => (category = '')}
				class="rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory ===
				''
					? 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white'
					: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
			>
				All
			</button>
			{#each categories as value (value)}
				<button
					type="button"
					onclick={() => (category = value)}
					class="rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory ===
					value
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white'
						: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
				>
					{storyCategoryLabel(value)}
				</button>
			{/each}
		</div>
	{/if}

	{#if errorMessage}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{errorMessage}</p>
		</div>
	{/if}

	{#if storyCount === 0}
		<div class="flex flex-col items-center gap-4">
			<EmptyState
				icon={faBook}
				title="No stories yet"
				description="Write a story here, or from a role or project on your profile, where it starts out linked to that entry."
			/>
			{@render addButton()}
		</div>
	{:else}
		{#each shownGroups as group (group.key)}
			<section class="space-y-3">
				<h3
					class="flex items-center gap-2 text-sm font-semibold tracking-wide text-[var(--dash-text-secondary)] uppercase"
				>
					{#if group.kind === 'work_experience' && group.id !== null}
						<FontAwesomeIcon icon={faBriefcase} class="h-3.5 w-3.5" />
						<a
							href={resolve('/(app)/profile/(data)/work-experience/[id]', { id: String(group.id) })}
							class="hover:text-[var(--dash-text)] hover:underline"
						>
							{group.label}
						</a>
					{:else if group.kind === 'side_project' && group.id !== null}
						<FontAwesomeIcon icon={faCode} class="h-3.5 w-3.5" />
						<a
							href={resolve('/(app)/profile/(data)/side-projects/[id]', { id: String(group.id) })}
							class="hover:text-[var(--dash-text)] hover:underline"
						>
							{group.label}
						</a>
					{:else}
						{group.label}
					{/if}
				</h3>
				{#each group.stories as story (story.id)}
					<ItemCard
						id={story.id}
						href={resolve('/(app)/profile/(data)/stories/[id]', { id: String(story.id) })}
						icon={faBook}
						iconColor="text-blue-600"
					>
						{#snippet title()}
							{story.title || 'Untitled story'}
						{/snippet}

						{#snippet subtitle()}
							{#if story.project}
								<span class="text-xs text-[var(--dash-text-muted)]">{story.project}</span>
							{/if}
							{#if story.category}
								<span
									class="rounded-full bg-[var(--dash-info-light)] px-2 py-0.5 text-xs font-medium text-[var(--dash-info)]"
								>
									{storyCategoryLabel(story.category)}
								</span>
							{/if}
						{/snippet}

						{#snippet meta()}
							<EntryMeta counts={[]} missing={story.written ? null : 'Nothing written yet'} />
						{/snippet}

						{#snippet headerActions()}
							<button
								type="button"
								onclick={() => (deleteId = story.id)}
								class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
								aria-label="Delete story"
							>
								<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
							</button>
						{/snippet}
					</ItemCard>
				{/each}
			</section>
		{/each}
	{/if}
</div>

<ConfirmModal
	isOpen={deleteId !== null}
	title="Delete story"
	message="Are you sure you want to delete this story? This action cannot be undone."
	onCancel={() => (deleteId = null)}
	onConfirm={deleteStory}
/>
