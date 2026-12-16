<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { invalidate, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import { SITE_TEMPLATE_TAGS } from '#lib/profile-visibility.ts';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import ProjectRepoFetch from '#lib/components/ProjectRepoFetch.svelte';
	import ProjectSuggestions from '#lib/components/ProjectSuggestions.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import ProjectSourcesPointer from '../../../components/ProjectSourcesPointer.svelte';
	import TechnologyChips from '../../../components/TechnologyChips.svelte';
	import ProjectLinkFields from '../../../components/ProjectLinkFields.svelte';
	import ProjectAchievements from '../../../components/ProjectAchievements.svelte';
	import ProjectImages from '../../../components/ProjectImages.svelte';
	import ProjectVisibility from '../../../components/ProjectVisibility.svelte';
	import Card from '../../../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	// Everything below that starts from `data` does so once, at mount: the
	// fields, their auto-save baselines and the row stores are the page's own
	// from then on. The one thing that changes a project under an open editor is
	// a proposal applied from the chat panel, and that mounts the page again.
	remountOnAppliedChange();
	const loaded = untrack(() => data);

	let logoUrl = $state(loaded.logoUrl);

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
	let editStars = $state(loadedBasics.stars);
	let editStartDate = $state(loadedBasics.startDate);
	let editEndDate = $state(loadedBasics.endDate);
	let editTags = $state<string[]>(
		Array.isArray(loaded.project.tags) ? (loaded.project.tags as string[]) : []
	);
	let showDeleteConfirm = $state(false);

	// Saved the moment it flips, like the Site switch it pairs with, and put
	// back if the write fails, so the switch never shows a state that is not
	// stored.
	let editFeatured = $state(loaded.project.featured === true);
	let featuredError = $state<string | null>(null);

	async function saveFeatured(featured: boolean) {
		const before = editFeatured;
		editFeatured = featured;
		featuredError = null;
		try {
			const response = await fetch(`/api/side-project/${project.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				// `expected` is what this page last saw, which the endpoint checks so
				// a stale tab cannot overwrite a newer value (see patchBody).
				body: JSON.stringify({ section: 'basic', featured, expected: { featured: before } })
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
			refresh();
		} catch (e) {
			editFeatured = before;
			featuredError = e instanceof Error ? e.message : 'Could not save that';
		}
	}

	// The card's two lines, saved when a field is left, through the same
	// PATCH and the same stale-tab check as the switch above.
	let editCardSummary = $state(String(loaded.project.featured_summary ?? ''));
	let editCardResult = $state(String(loaded.project.featured_result ?? ''));
	let cardError = $state<string | null>(null);

	async function saveCard(patch: {
		featured_summary?: string | null;
		featured_result?: string | null;
	}) {
		const before = {
			featured_summary: editCardSummary || null,
			featured_result: editCardResult || null
		};
		const expected = Object.fromEntries(
			Object.keys(patch).map((k) => [k, before[k as keyof typeof before]])
		);
		if ('featured_summary' in patch) editCardSummary = patch.featured_summary ?? '';
		if ('featured_result' in patch) editCardResult = patch.featured_result ?? '';
		cardError = null;
		try {
			const response = await fetch(`/api/side-project/${project.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ section: 'basic', ...patch, expected })
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
		} catch (e) {
			editCardSummary = before.featured_summary ?? '';
			editCardResult = before.featured_result ?? '';
			cardError = e instanceof Error ? e.message : 'Could not save that';
		}
	}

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
			stars: v.stars || null,
			start_date: v.startDate || null,
			end_date: v.endDate || null
		};
	}
	const basicsField = autoSaveField<ProjectBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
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
			editName = v.name;
			editRole = v.role;
			editUrl = v.url;
			editRepoUrl = v.repoUrl;
			editSummary = v.summary;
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
	let achievements = $state<{ add: (text: string) => void; first: () => string } | null>(null);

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

	let tagsError = $state<string | null>(null);

	/**
	 * The switches' and the version tags' one write, against the tags this page
	 * last saw so a stale tab is refused rather than dropping a tag.
	 */
	async function saveTags(next: string[]) {
		const before = editTags;
		tagsError = null;
		const response = await fetch(`/api/side-project/${project.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				section: 'basic',
				tags: next.length > 0 ? next : null,
				expected: { tags: before.length > 0 ? before : null }
			})
		});
		if (!response.ok) {
			const failed = await response.json().catch(() => ({}));
			tagsError = failed.message || failed.error || `Save failed (${response.status})`;
			throw new Error(tagsError ?? 'Save failed');
		}
		editTags = next;
		refresh();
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
				field="name"
				label="Project name"
				required
				bind:value={editName}
			/>

			<TranslatableField
				entity="side_project"
				id={project.id}
				field="project_role"
				label="Your role"
				bind:value={editRole}
				placeholder="e.g. Contributor, Co-founder"
				hint="Leave empty if it's your own project."
			/>

			<ProjectLinkFields
				idPrefix="edit"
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
				field="summary"
				label="Summary"
				multiline
				rows={4}
				bind:value={editSummary}
				placeholder="Brief description of the project..."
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
			initial={loaded.project.side_project_technologies}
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
		initial={loaded.project.side_project_achievements}
		onChanged={refresh}
	/>

	<ProjectImages
		entityType="side_project"
		entityId={project.id}
		bind:logoUrl
		images={data.images}
		logoNote="The logo goes on the project's slide when it is featured on your site."
		onChanged={() => void refreshAll()}
	/>

	<ProjectVisibility
		tags={editTags}
		onTags={saveTags}
		featured={editFeatured}
		onFeatured={saveFeatured}
		cardSummary={editCardSummary}
		cardResult={editCardResult}
		fallbackSummary={firstSentence(String(editSummary ?? ''))}
		fallbackResult={firstSentence(achievements?.first() ?? '')}
		onCard={saveCard}
		error={featuredError ?? cardError ?? tagsError}
	/>

	<!-- Danger Zone -->
	<Card padding="lg">
		<div class="space-y-3">
			<div class="mb-2 flex items-center gap-2">
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
					Danger Zone
				</h2>
			</div>

			<p class="text-sm text-[var(--dash-text-secondary)]">
				Permanently remove this side project and all associated data.
			</p>

			<button
				type="button"
				onclick={() => (showDeleteConfirm = true)}
				class="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/20"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete Side Project
			</button>
		</div>
	</Card>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Side Project"
	message="Are you sure you want to permanently delete this side project? All achievements and technologies will also be deleted. This action cannot be undone."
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
