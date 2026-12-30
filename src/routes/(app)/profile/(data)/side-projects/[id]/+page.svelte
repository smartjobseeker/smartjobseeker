<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import { SITE_TEMPLATE_TAGS } from '#lib/profile-visibility.ts';
	import ProjectRepoFetch from '#lib/components/ProjectRepoFetch.svelte';
	import ProjectSuggestions from '#lib/components/ProjectSuggestions.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import DeleteEntry from '../../../components/DeleteEntry.svelte';
	import ProjectSourcesPointer from '../../../components/ProjectSourcesPointer.svelte';
	import TechnologyChips from '../../../components/TechnologyChips.svelte';
	import ProjectLinkFields from '../../../components/ProjectLinkFields.svelte';
	import ProjectAchievements from '../../../components/ProjectAchievements.svelte';
	import Card from '../../../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	// Everything below that starts from `data` does so once, at mount: the
	// fields, their auto-save baselines and the row stores are the page's own
	// from then on. The one thing that changes a project under an open editor is
	// a change applied by an agent, and that mounts the page again: from the
	// chat panel at once, from anywhere else once a field or a store says (by
	// its `follow`) that `data` holds something it has not saved.
	const loaded = untrack(() => data);

	let project = $derived(data.project);

	const sourcesHref = $derived(
		resolve('/(app)/profile/(data)/side-projects/[id]/sources', { id: String(project.id) })
	);

	/**
	 * Re-read the row this editor was built from, once a save has landed.
	 *
	 * The project comes from the layout's load, which SvelteKit keeps across a
	 * move between the tabs — so without this, leaving Details and coming back
	 * rebuilds the form from the values the page was opened with and the edit
	 * appears to have been thrown away. See `projectDetailDep`.
	 */
	function refresh() {
		void invalidate(projectDetailDep('side_project', project.id));
	}

	// Both child collections save as you type, through `sectionRows` and
	// `/api/profile-section/…`: the technologies in TechnologyChips, the
	// achievements in ProjectAchievements. A role project's page shares the
	// technologies, links, images and visibility parts, not the achievements:
	// it keeps what came of the project as one Outcome text.

	// Form states
	const loadedBasics = basicsOf(loaded.project);
	let editName = $state(loadedBasics.name);
	let editRole = $state(loadedBasics.role);
	let editUrl = $state(loadedBasics.url);
	let editRepoUrl = $state(loadedBasics.repoUrl);
	let editSummary = $state(loadedBasics.summary);
	let editDescription = $state(loadedBasics.description);
	let editOutcome = $state(loadedBasics.outcome);
	let editStars = $state(loadedBasics.stars);
	let editStartDate = $state(loadedBasics.startDate);
	let editEndDate = $state(loadedBasics.endDate);
	let showDeleteConfirm = $state(false);

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toISOString().split('T')[0];
	}

	type ProjectBasics = {
		name: string;
		role: string;
		url: string;
		repoUrl: string;
		summary: string;
		description: string;
		outcome: string;
		stars: string;
		startDate: string;
		endDate: string;
	};

	/** A loaded project as the form holds it. */
	function basicsOf(p: PageData['project']): ProjectBasics {
		return {
			name: p.name || '',
			role: p.project_role || '',
			url: p.url || '',
			repoUrl: p.repo_url || '',
			summary: p.summary || '',
			description: p.description || '',
			outcome: p.outcome || '',
			stars: p.stars?.toString() || '',
			startDate: formatDate(p.start_date),
			endDate: formatDate(p.end_date)
		};
	}
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function basicsBody(v: ProjectBasics) {
		return {
			name: v.name,
			project_role: v.role,
			url: v.url,
			repo_url: v.repoUrl,
			summary: v.summary,
			description: v.description,
			outcome: v.outcome,
			stars: v.stars || null,
			start_date: v.startDate || null,
			end_date: v.endDate || null
		};
	}
	const basicsField = autoSaveField<ProjectBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
		follow: () => basicsOf(data.project),
		save: async (v, prev) => {
			const body = patchBody(basicsBody(v), basicsBody(prev));
			if (!body) return;

			const response = await fetch(`/api/side-project/${project.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ section: 'basic', ...body })
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
		},
		onSaved: (v) => {
			fieldHistory.saved('side_project', project.id);
			editName = v.name;
			editRole = v.role;
			editUrl = v.url;
			editRepoUrl = v.repoUrl;
			editSummary = v.summary;
			editDescription = v.description;
			editOutcome = v.outcome;
			editStars = v.stars;
			editStartDate = v.startDate;
			editEndDate = v.endDate;
			refresh();
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		basicsField.set({
			name: editName,
			role: editRole,
			url: editUrl,
			repoUrl: editRepoUrl,
			summary: editSummary,
			description: editDescription,
			outcome: editOutcome,
			stars: editStars,
			startDate: editStartDate,
			endDate: editEndDate
		})
	);

	/**
	 * Apply what the user ticked in the GitHub proposal list.
	 *
	 * These are the same `$state` variables the form binds to, so the existing
	 * `$effect` → `basicsField` autosave picks the change up and writes it — the
	 * fetch needs no save path of its own.
	 */
	let achievements = $state<{ add: (text: string) => void } | null>(null);

	/** An answered question, drafted into a bullet, saved like any typed one. */
	function applyDraftedAchievement(achievement: string) {
		achievements?.add(achievement);
	}

	/** The chips component owns its own store, so ticked technologies reach it by ref. */
	let technologiesRef = $state<{ addTechnologies: (names: string[]) => void } | null>(null);

	/**
	 * What the repo scan and the suggestions should not offer again. Read from
	 * the layout's load, which `refresh` re-runs after every write, as on a role
	 * project's page.
	 */
	const currentTechnologies = $derived(
		(data.project.side_project_technologies ?? []).map((t) => t.name ?? '').filter(Boolean)
	);

	function applyRepoTechnologies(names: string[]) {
		technologiesRef?.addTechnologies(names);
	}

	function applyRepoMetadata(values: Partial<Record<string, string>>) {
		if (values.name !== undefined) editName = values.name;
		if (values.url !== undefined) editUrl = values.url;
		if (values.summary !== undefined) editSummary = values.summary;
		if (values.stars !== undefined) editStars = values.stars;
		if (values.start_date !== undefined) editStartDate = values.start_date;
		if (values.end_date !== undefined) editEndDate = values.end_date;
	}
</script>

<div class="space-y-6" use:armOn={basicsField.arm}>
	<!-- Basic Info -->
	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Basic Information</h2>
		<!-- The short fields share rows, the summary takes the full width, as on
		     a role. Six columns so the last row can hold three: the first four
		     cells (name, role and ProjectLinkFields' two links) take half each,
		     and the dates and the stars a third. -->
		<div
			class="grid grid-cols-1 gap-x-4 gap-y-5 md:grid-cols-6 md:[&>*]:col-span-3 md:[&>*:nth-child(n+5)]:col-span-2"
		>
			<TranslatableField
				entity="side_project"
				id={project.id}
				history
				field="name"
				label="Project name"
				required
				bind:value={editName}
			/>

			<TranslatableField
				entity="side_project"
				id={project.id}
				history
				field="project_role"
				label="Your role"
				bind:value={editRole}
				placeholder="e.g. Contributor, Co-founder"
				hint="Leave empty if it's your own project."
			/>

			<ProjectLinkFields
				idPrefix="edit"
				history={{ entity: 'side_project', id: project.id }}
				bind:url={editUrl}
				bind:repoUrl={editRepoUrl}
				bind:startDate={editStartDate}
				bind:endDate={editEndDate}
			/>

			<div>
				<label for="edit-stars" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					GitHub stars
				</label>
				<input
					type="number"
					id="edit-stars"
					bind:value={editStars}
					min="0"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
		</div>

		<div class="mt-5">
			<TranslatableField
				entity="side_project"
				id={project.id}
				history
				field="summary"
				label="Summary"
				multiline
				rows={3}
				bind:value={editSummary}
				placeholder="A few lines on what it is and what you built"
				hint="What a CV prints. The description and outcome are for your portfolio."
			/>
		</div>
		<div class="mt-5">
			<TranslatableField
				entity="side_project"
				id={project.id}
				history
				field="description"
				label="Description"
				multiline
				rows={4}
				bind:value={editDescription}
				placeholder="What is it, why did you make it, and how does it work?"
			/>
		</div>
		<div class="mt-5">
			<TranslatableField
				entity="side_project"
				id={project.id}
				history
				field="outcome"
				label="Outcome"
				multiline
				rows={3}
				bind:value={editOutcome}
				placeholder="What came of it?"
			/>
		</div>
		<ProjectSourcesPointer count={data.sourceCount} href={sourcesHref} />
		<ProjectRepoFetch
			kind="side_project"
			projectId={project.id}
			repoUrl={editRepoUrl}
			current={{
				name: editName,
				url: editUrl,
				summary: editSummary,
				stars: editStars,
				start_date: editStartDate,
				end_date: editEndDate
			}}
			{currentTechnologies}
			onApply={applyRepoMetadata}
			onApplyTechnologies={applyRepoTechnologies}
			onSetRepoUrl={(v) => (editRepoUrl = v)}
		/>
		<ProjectSuggestions
			kind="side_project"
			projectId={project.id}
			currentSummary={editSummary}
			{currentTechnologies}
			onApplySummary={(v) => (editSummary = v)}
			onApplyTechnologies={applyRepoTechnologies}
			onApplyAchievement={applyDraftedAchievement}
		/>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={basicsField} />
		</div>
	</Card>

	<!-- Technologies -->
	<Card padding="lg">
		<TechnologyChips
			bind:this={technologiesRef}
			resource="side_project_technology"
			parentKey="side_project_id"
			parentId={project.id}
			profileId={data.profileId}
			initial={project.side_project_technologies}
			templates={SITE_TEMPLATE_TAGS}
			onChanged={refresh}
		/>
	</Card>

	<ProjectAchievements
		bind:this={achievements}
		resource="side_project_achievement"
		parentKey="side_project_id"
		parentId={loaded.project.id}
		profileId={loaded.profileId}
		initial={project.side_project_achievements}
		onChanged={refresh}
	/>

	<DeleteEntry
		what="this side project"
		consequence="Its achievements, technologies and screenshots go with it. Its stories and files are kept. This cannot be undone."
		onclick={() => (showDeleteConfirm = true)}
	/>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Side Project"
	message="Are you sure you want to permanently delete this side project? Its achievements, technologies and screenshots will also be deleted; its stories and files are kept. This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/side-projects?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(project.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
