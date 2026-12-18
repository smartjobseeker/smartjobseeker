<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBook, faBriefcase } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import { storyCategoryLabel } from '#lib/interview/story-categories.ts';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import EmptyState from '../../components/EmptyState.svelte';
	import ItemCard from '../../components/ItemCard.svelte';
	import EntryMeta from '../../components/EntryMeta.svelte';
	import ReorderableList from '../../components/ReorderableList.svelte';
	import ReorderButtons from '../../components/ReorderButtons.svelte';
	import { getWorkExperienceLogoUrl } from '#lib/utils/entity-media-url.ts';
	import { rolePlace } from '#lib/work-mode.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let experiences = $derived(data.experiences);
	let showAddForm = $state(false);
	let reorderMode = $state(false);

	// Form states for new entry
	let newName = $state('');
	let newPosition = $state('');
	let newLocation = $state('');
	let newWebsite = $state('');
	let newDescription = $state('');
	let newSummary = $state('');
	let newStartDate = $state('');
	let newEndDate = $state('');

	function formatDisplayDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			year: 'numeric'
		});
	}

	function resetAddForm() {
		showAddForm = false;
		newName = '';
		newPosition = '';
		newLocation = '';
		newWebsite = '';
		newDescription = '';
		newSummary = '';
		newStartDate = '';
		newEndDate = '';
	}
</script>

<svelte:head>
	<title>Experience - Profile - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader
		title="Work Experience"
		icon={faBriefcase}
		showAddButton={!showAddForm && experiences.length > 0}
		addLabel="Add Experience"
		onAdd={() => (showAddForm = true)}
	>
		{#snippet actions()}
			{#if !showAddForm && !reorderMode && experiences.length > 1}
				<ReorderButtons ordering={data.ordering} onReorder={() => (reorderMode = true)} compact />
			{/if}
		{/snippet}
	</SectionHeader>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Add Form -->
	{#if showAddForm}
		<!-- Enhanced so a refused create keeps what was typed — see side-projects. -->
		<form
			method="POST"
			action="?/create"
			use:enhance
			class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
		>
			<h3 class="mb-4 font-medium text-[var(--dash-text)]">Add New Work Experience</h3>
			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label for="new-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Company Name <span class="text-[var(--dash-error)]">*</span>
						</label>
						<input
							type="text"
							id="new-name"
							name="name"
							bind:value={newName}
							placeholder="e.g., Acme Corp"
							required
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-position"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Position <span class="text-[var(--dash-error)]">*</span>
						</label>
						<input
							type="text"
							id="new-position"
							name="position"
							bind:value={newPosition}
							placeholder="e.g., Senior Software Engineer"
							required
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-location"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Location
						</label>
						<input
							type="text"
							id="new-location"
							name="location"
							bind:value={newLocation}
							placeholder="e.g., San Francisco, CA"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label for="new-website" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Website
						</label>
						<input
							type="url"
							id="new-website"
							name="website"
							bind:value={newWebsite}
							placeholder="https://company.com"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-start-date"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Start Date
						</label>
						<input
							type="date"
							id="new-start-date"
							name="start_date"
							bind:value={newStartDate}
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-end-date"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							End Date
						</label>
						<input
							type="date"
							id="new-end-date"
							name="end_date"
							bind:value={newEndDate}
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>
				</div>

				<div>
					<label
						for="new-description"
						class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
					>
						Company description
					</label>
					<textarea
						id="new-description"
						name="description"
						bind:value={newDescription}
						rows={2}
						placeholder="Brief description of the company..."
						class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					></textarea>
				</div>

				<div>
					<label for="new-summary" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Summary
					</label>
					<textarea
						id="new-summary"
						name="summary"
						bind:value={newSummary}
						rows={3}
						placeholder="Summary of your role and responsibilities..."
						class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					></textarea>
				</div>
			</div>

			<div class="mt-4 flex justify-end gap-2">
				<button
					type="button"
					onclick={resetAddForm}
					class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					Create & Edit Details
				</button>
			</div>
		</form>
	{/if}

	<!-- Experiences List -->
	{#if experiences.length === 0 && !showAddForm}
		<EmptyState
			icon={faBriefcase}
			title="No work experience yet"
			description="Add your professional work history, including companies, positions, and achievements."
			actionLabel="Add First Experience"
			onAction={() => (showAddForm = true)}
		/>
	{:else}
		<ReorderableList
			bind:reorderMode
			items={experiences}
			ordering={data.ordering}
			type="work-experience"
			label="Experience"
			disabled={showAddForm}
			toolbar={false}
		>
			{#snippet row(exp)}
				<FontAwesomeIcon
					icon={faBriefcase}
					class="h-4 w-4 flex-shrink-0 text-[var(--dash-primary)]"
				/>
				<h3 class="truncate text-base font-semibold text-[var(--dash-text)]">
					{exp.position || 'Untitled'}
				</h3>
				{#if exp.name}
					<span class="flex-shrink-0 truncate text-xs text-[var(--dash-text-muted)]">
						{exp.name}
					</span>
				{/if}
			{/snippet}
		</ReorderableList>

		{#if !reorderMode}
			<div class="space-y-3">
				{#each experiences as exp (exp.id)}
					<ItemCard
						id={exp.id}
						href={resolve('/(app)/profile/(data)/work-experience/[id]', { id: String(exp.id) })}
						icon={faBriefcase}
						imageUrl={getWorkExperienceLogoUrl(exp)}
						imageAlt="{exp.name} logo"
					>
						{#snippet title()}
							{exp.position}
						{/snippet}

						{#snippet subtitle()}
							<span class="max-w-[150px] truncate sm:max-w-none">{exp.name}</span>
							{@const place = rolePlace(exp)}
							{#if place}
								<span class="text-[var(--dash-text-muted)]">•</span>
								<span class="max-w-[100px] truncate sm:max-w-none">{place}</span>
							{/if}
						{/snippet}

						{#snippet dateline()}
							{formatDisplayDate(exp.start_date) || 'N/A'} – {formatDisplayDate(exp.end_date) ||
								'Present'}
						{/snippet}

						{#snippet meta()}
							<EntryMeta
								counts={[
									[exp.work_experience_achievements.length, 'achievement', 'achievements'],
									[exp.work_experience_projects.length, 'project', 'projects'],
									[exp.work_experience_technologies.length, 'technology', 'technologies'],
									[data.storyCounts[exp.id] ?? 0, 'story', 'stories']
								]}
								missing={exp.work_experience_achievements.length === 0 &&
								exp.work_experience_projects.length === 0
									? 'No achievements or projects yet'
									: null}
							/>
						{/snippet}
					</ItemCard>
				{/each}
			</div>
		{/if}
	{/if}

	<!-- Interview stories that are about nothing yet. A story is found on the
	     role or project it is about; these have nowhere else to show, so the
	     card stays until each is linked (in its editor) or deleted. -->
	{#if data.unlinkedStories.length > 0 && !reorderMode}
		<Card padding="lg">
			<h2 class="mb-1 text-lg font-semibold text-[var(--dash-text)]">
				Stories not linked to a role
			</h2>
			<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
				Interview stories show on the role or project they are about. Open one and choose what it is
				about to move it there.
			</p>
			<div class="space-y-2">
				{#each data.unlinkedStories as story (story.id)}
					<a
						href={resolve('/(app)/profile/(data)/stories/[id]', { id: String(story.id) })}
						class="flex items-center gap-3 rounded-lg border border-[var(--dash-border)] px-4 py-3 transition-colors hover:border-[var(--dash-primary)]/40"
					>
						<FontAwesomeIcon icon={faBook} class="h-4 w-4 shrink-0 text-[var(--dash-primary)]" />
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[var(--dash-text)]">
								{story.title || 'Untitled story'}
							</span>
							{#if story.category || !story.written}
								<span class="mt-0.5 block text-xs text-[var(--dash-text-muted)]">
									{[
										story.category ? storyCategoryLabel(story.category) : '',
										story.written ? '' : 'Nothing written yet'
									]
										.filter(Boolean)
										.join(' · ')}
								</span>
							{/if}
						</span>
					</a>
				{/each}
			</div>
		</Card>
	{/if}
</div>
