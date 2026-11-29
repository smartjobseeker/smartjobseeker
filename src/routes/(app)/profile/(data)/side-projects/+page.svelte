<script lang="ts">
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faExternalLink, faLightbulb, faPencil, faStar } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import EmptyState from '../../components/EmptyState.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import ItemCard from '../../components/ItemCard.svelte';
	import ReorderableList from '../../components/ReorderableList.svelte';
	import { getSideProjectImageUrl, getSideProjectLogoUrl } from '#lib/utils/entity-media-url.ts';
	import { formatProjectUrl } from '#lib/tools/url-utils.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let projects = $derived(data.projects);
	let expandedId = $state<number | null>(null);
	let showAddForm = $state(false);
	let deleteId = $state<number | null>(null);
	let reorderMode = $state(false);

	// Form states for new entry
	let newName = $state('');
	let newUrl = $state('');
	let newRepoUrl = $state('');
	let newSummary = $state('');
	let newStars = $state('');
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

	function toggleExpand(id: number) {
		expandedId = expandedId === id ? null : id;
	}

	function resetAddForm() {
		showAddForm = false;
		newName = '';
		newUrl = '';
		newRepoUrl = '';
		newSummary = '';
		newStars = '';
		newStartDate = '';
		newEndDate = '';
	}
</script>

<svelte:head>
	<title>Side Projects - Profile - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader
		title="Side Projects"
		icon={faLightbulb}
		showAddButton={!showAddForm && projects.length > 0}
		addLabel="Add Project"
		onAdd={() => (showAddForm = true)}
	/>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Add Form -->
	{#if showAddForm}
		<!--
			Enhanced so a refused create keeps what was typed. Without it the
			failure is a full page load: the response re-renders the list with
			`form.error` at the top and the add form gone, along with every field
			the applicant had filled in — the error is about one of them, and
			it is the one thing they can no longer see.
		-->
		<form
			method="POST"
			action="?/create"
			use:enhance
			class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
		>
			<h3 class="mb-4 font-medium text-[var(--dash-text)]">Add New Side Project</h3>
			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label for="new-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Project Name <span class="text-[var(--dash-error)]">*</span>
						</label>
						<input
							type="text"
							id="new-name"
							name="name"
							bind:value={newName}
							placeholder="e.g., Open Source Library"
							required
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label for="new-url" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							URL
						</label>
						<input
							type="url"
							id="new-url"
							name="url"
							bind:value={newUrl}
							placeholder="https://github.com/user/project"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label
							for="new-repo-url"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Repo URL
						</label>
						<input
							type="url"
							id="new-repo-url"
							name="repo_url"
							bind:value={newRepoUrl}
							placeholder="e.g., https://github.com/you/project"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<div>
						<label for="new-stars" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							GitHub Stars
						</label>
						<input
							type="number"
							id="new-stars"
							name="stars"
							bind:value={newStars}
							placeholder="e.g., 150"
							min="0"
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
					<label for="new-summary" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Summary
					</label>
					<textarea
						id="new-summary"
						name="summary"
						bind:value={newSummary}
						rows={3}
						placeholder="Brief description of the project..."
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

	<!-- Projects List -->
	{#if projects.length === 0 && !showAddForm}
		<EmptyState
			icon={faLightbulb}
			title="No side projects yet"
			description="Add your personal projects, open source contributions, and experiments to showcase your skills."
			actionLabel="Add First Project"
			onAction={() => (showAddForm = true)}
		/>
	{:else}
		<ReorderableList
			bind:reorderMode
			items={projects}
			ordering={data.ordering}
			type="side-projects"
			label="Projects"
			disabled={showAddForm}
		>
			{#snippet row(project)}
				<FontAwesomeIcon
					icon={faLightbulb}
					class="h-4 w-4 flex-shrink-0 text-[var(--dash-primary)]"
				/>
				<h3 class="truncate text-base font-semibold text-[var(--dash-text)]">
					{project.name || 'Untitled'}
				</h3>
				{#if project.stars}
					<span class="flex-shrink-0 text-sm text-amber-500">
						<FontAwesomeIcon icon={faStar} class="h-3 w-3" />
						{project.stars}
					</span>
				{/if}
			{/snippet}
		</ReorderableList>

		{#if !reorderMode}
			<div class="space-y-3">
				{#each projects as project (project.id)}
					<ItemCard
						id={project.id}
						{expandedId}
						onToggle={toggleExpand}
						icon={faLightbulb}
						imageUrl={getSideProjectLogoUrl(project) ?? getSideProjectImageUrl(project)}
						imageAlt="{project.name} {getSideProjectLogoUrl(project) ? 'logo' : 'image'}"
					>
						{#snippet title()}
							{project.name}
							{#if project.featured}
								<span
									class="ml-1.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 align-middle text-[10px] font-medium text-amber-600"
								>
									Featured
								</span>
							{/if}
							{#if project.stars}
								<span class="ml-2 text-sm text-amber-500">
									<FontAwesomeIcon icon={faStar} class="h-3 w-3" />
									{project.stars}
								</span>
							{/if}
						{/snippet}

						{#snippet subtitle()}
							<span class="max-w-[200px] truncate sm:max-w-none">
								{project.side_project_technologies.map((t) => t.name).join(', ') ||
									'No technologies listed'}
							</span>
						{/snippet}

						{#snippet dateline()}
							{formatDisplayDate(project.start_date) || 'N/A'} – {formatDisplayDate(
								project.end_date
							) || 'Present'}
						{/snippet}

						{#snippet expandedContent()}
							<!-- URL link in top right -->
							{#if project.url}
								<ExternalLink
									href={project.url}
									target="_blank"
									rel="noopener"
									class="absolute top-3 right-3 flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)]"
								>
									{formatProjectUrl(project.url).displayLabel}
									<FontAwesomeIcon icon={faExternalLink} class="h-3 w-3" />
								</ExternalLink>
							{/if}

							{#if project.project_role}
								<div>
									<p class="mb-1 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
										Your role
									</p>
									<p class="text-sm text-[var(--dash-text)]">{project.project_role}</p>
								</div>
							{/if}

							{#if project.summary}
								<div>
									<p class="mb-1 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
										Summary
									</p>
									<p class="text-sm text-[var(--dash-text)]">{project.summary}</p>
								</div>
							{/if}

							{#if project.side_project_achievements.length > 0}
								<div>
									<p class="mb-2 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
										Achievements
									</p>
									<ul class="space-y-1 text-sm text-[var(--dash-text)]">
										{#each project.side_project_achievements as achievement (achievement.id)}
											<li class="flex items-start gap-2">
												<span class="mt-1 text-[var(--dash-primary)]">•</span>
												<span>{achievement.description}</span>
											</li>
										{/each}
									</ul>
								</div>
							{/if}
						{/snippet}

						{#snippet headerActions()}
							<a
								href={resolve('/(app)/profile/(data)/side-projects/[id]', {
									id: String(project.id)
								})}
								class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
								aria-label="Edit"
								onclick={(e) => e.stopPropagation()}
							>
								<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
							</a>
						{/snippet}
					</ItemCard>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<!-- Delete Confirmation Modal -->
<ConfirmModal
	isOpen={deleteId !== null}
	title="Delete Project"
	message="Are you sure you want to delete this project? All achievements and technologies will also be deleted. This action cannot be undone."
	onCancel={() => (deleteId = null)}
	onConfirm={() => {
		if (deleteId !== null) {
			const form = document.createElement('form');
			form.method = 'POST';
			form.action = '?/delete';
			const input = document.createElement('input');
			input.type = 'hidden';
			input.name = 'id';
			input.value = String(deleteId);
			form.appendChild(input);
			document.body.appendChild(form);
			form.submit();
		}
	}}
/>
