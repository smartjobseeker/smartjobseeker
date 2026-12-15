<script lang="ts">
	/**
	 * A role project's own fields.
	 *
	 * This was an accordion row on the role's page — five components deep inside
	 * a section inside a page, which is why it had run to three hundred lines by
	 * the time it grew source scanning, notes and proposals. Nothing here is new;
	 * it is the same editor with room around it.
	 *
	 * The saves still go through `sectionRows`, with this project as the only row.
	 * A section of one is a slightly odd thing to say, but the alternative is a
	 * second write path for the same table — and this one already knows the
	 * draft/POST/PATCH rules, the body mapping and the per-row indicator.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import ShowOnSwitches from '#lib/components/ShowOnSwitches.svelte';
	import FeaturedSwitch from '#lib/components/FeaturedSwitch.svelte';
	import FeaturedCardFields from '#lib/components/FeaturedCardFields.svelte';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import ProjectRepoFetch from '#lib/components/ProjectRepoFetch.svelte';
	import ProjectSuggestions from '#lib/components/ProjectSuggestions.svelte';
	import ProjectInterview from '#lib/components/ProjectInterview.svelte';
	import { sectionRows } from '#lib/components/section-rows.svelte.ts';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { SITE_TEMPLATE_TAGS, setShownOn, shownOnTemplate } from '#lib/profile-visibility.ts';
	import Card from '../../../../../../components/Card.svelte';
	import TechnologyChips from '../../../../../components/TechnologyChips.svelte';
	import ProjectSourcesPointer from '../../../../../components/ProjectSourcesPointer.svelte';
	import {
		blankProject,
		projectBody,
		projectIsWorthCreating,
		toProjectData,
		type ProjectData
	} from '../../../../../components/work-experience-projects';

	let { data }: { data: PageData } = $props();

	const sourcesHref = $derived(
		resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]/sources', {
			id: String(data.experience.id),
			pid: String(data.project.id)
		})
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
		void invalidate(projectDetailDep('work_experience_project', data.project.id));
	}

	// The store (and the technologies list below) start from `data` once, at
	// mount, and own the row from then on. A proposal applied from the chat
	// panel is the one thing that changes it under an open editor, and that
	// mounts the page again.
	remountOnAppliedChange();
	const loaded = untrack(() => data);

	const store = sectionRows({
		resource: 'work_experience_project',
		parentKey: 'work_experience_id',
		parentId: loaded.experience.id,
		profileId: loaded.profileId,
		initial: [loaded.project],
		toData: toProjectData,
		blank: blankProject,
		toBody: projectBody,
		canCreate: projectIsWorthCreating,
		onChanged: refresh
	});

	const row = $derived(store.rows[0]);
	const technologies = $derived(data.project.work_experience_project_technologies ?? []);

	const inputClass =
		'w-full px-3 py-2 border border-[var(--dash-border)] rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)] focus:border-transparent';

	function set(patch: Partial<ProjectData>) {
		store.update(row, patch);
	}

	/** The chips component owns its own store, so proposals reach it by ref. */
	let technologiesRef = $state<{ addTechnologies: (names: string[]) => void } | null>(null);

	/**
	 * An answered question lands in `outcome`, whose placeholder is literally
	 * "What changed because of it?" — this table has no achievement rows, and
	 * that field is the same idea in singular form. Appended rather than
	 * replaced: a role's project can have more than one thing worth saying, and
	 * silently overwriting what is there would be the worse failure.
	 */
	function applyDraftedAchievement(achievement: string) {
		const current = (row.data.outcome ?? '').trim();
		set({ outcome: current ? `${current}\n${achievement}` : achievement });
		row.field.flush();
	}
</script>

<div class="space-y-6">
	<Card padding="lg">
		<div class="mb-4 flex items-center gap-3">
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">Details</h2>
			<AutoSaveIndicator field={row.field} idleLabel="Saves as you type" />
		</div>

		<div class="space-y-4">
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<TranslatableField
					entity="work_experience_project"
					id={row.id ?? 0}
					field="name"
					autocomplete="off"
					label="Project Name"
					required
					bind:value={() => row.data.name, (v) => set({ name: v })}
					onblur={row.field.flush}
					placeholder="e.g. Payments rewrite"
				/>
				<TranslatableField
					entity="work_experience_project"
					id={row.id ?? 0}
					field="project_role"
					autocomplete="off"
					label="Your role"
					bind:value={() => row.data.project_role, (v) => set({ project_role: v })}
					onblur={row.field.flush}
					placeholder="e.g. Tech lead"
					hint="Leave empty if it's the same as your job title."
				/>
				<div>
					<label for="proj-url" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Website URL
					</label>
					<input
						id="proj-url"
						type="url"
						value={row.data.url}
						autocomplete="off"
						oninput={(e) => set({ url: e.currentTarget.value })}
						onblur={row.field.flush}
						placeholder="https://example.com"
						class={inputClass}
					/>
				</div>
				<div>
					<label for="proj-repo" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Repo URL
					</label>
					<input
						id="proj-repo"
						type="url"
						value={row.data.repo_url}
						autocomplete="off"
						oninput={(e) => set({ repo_url: e.currentTarget.value })}
						onblur={row.field.flush}
						placeholder="https://github.com/you/project"
						class={inputClass}
					/>
				</div>
				<div class="grid grid-cols-2 gap-4">
					<div>
						<label for="proj-start" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Start Date
						</label>
						<input
							id="proj-start"
							type="date"
							value={row.data.start_date}
							onchange={(e) => set({ start_date: e.currentTarget.value })}
							class={inputClass}
						/>
					</div>
					<div>
						<label for="proj-end" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							End Date
						</label>
						<input
							id="proj-end"
							type="date"
							value={row.data.end_date}
							onchange={(e) => set({ end_date: e.currentTarget.value })}
							class={inputClass}
						/>
					</div>
				</div>
			</div>

			<TranslatableField
				entity="work_experience_project"
				id={row.id ?? 0}
				field="description"
				autocomplete="off"
				label="Description"
				multiline
				rows={4}
				bind:value={() => row.data.description, (v) => set({ description: v })}
				onblur={row.field.flush}
				placeholder="What was the project, and what did you do on it?"
			/>

			<TranslatableField
				entity="work_experience_project"
				id={row.id ?? 0}
				field="outcome"
				autocomplete="off"
				label="Outcome"
				multiline
				rows={3}
				bind:value={() => row.data.outcome, (v) => set({ outcome: v })}
				onblur={row.field.flush}
				placeholder="What changed because of it?"
			/>
		</div>

		<!--
			Only the site lists a role's projects, so this is the one switch a
			project has; the documents' switches would move nothing. Flushed at
			once, like a technology's: the row's auto-save otherwise waits for the
			next keystroke, and a switch has no next keystroke.
		-->
		<div class="mt-6 max-w-xs">
			<ShowOnSwitches
				tags={row.data.tags}
				ontoggle={(template, shown) => {
					set({ tags: setShownOn(row.data.tags, template, shown) });
					row.field.flush();
				}}
				templates={SITE_TEMPLATE_TAGS}
			/>
			<FeaturedSwitch
				featured={row.data.featured}
				onSite={shownOnTemplate(row.data.tags, 'portfolio')}
				ontoggle={(featured) => {
					set({ featured });
					row.field.flush();
				}}
			/>
			{#if row.data.featured}
				<FeaturedCardFields
					summary={row.data.featured_summary}
					result={row.data.featured_result}
					fallbackSummary={firstSentence(row.data.description)}
					fallbackResult={firstSentence(row.data.outcome)}
					onsave={(patch) => {
						set({
							...('featured_summary' in patch
								? { featured_summary: patch.featured_summary ?? '' }
								: {}),
							...('featured_result' in patch
								? { featured_result: patch.featured_result ?? '' }
								: {})
						});
						row.field.flush();
					}}
				/>
			{/if}
		</div>

		<ProjectSourcesPointer count={data.sourceCount} href={sourcesHref} />
		<!--
			The two proposal surfaces sit with the fields they fill, not on the
			Files & code tab that feeds them. A proposal you cannot see land is a
			proposal you have to go and check.
		-->
		<ProjectRepoFetch
			kind="work_experience_project"
			projectId={data.project.id}
			repoUrl={row.data.repo_url ?? ''}
			current={{
				name: row.data.name ?? '',
				url: row.data.url ?? '',
				description: row.data.description ?? '',
				start_date: row.data.start_date ?? '',
				end_date: row.data.end_date ?? ''
			}}
			currentTechnologies={technologies.map((t) => t.name ?? '').filter(Boolean)}
			onApply={(values: Record<string, string>) => {
				set(values as Partial<ProjectData>);
				row.field.flush();
			}}
			onApplyTechnologies={(names: string[]) => technologiesRef?.addTechnologies(names)}
			onSetRepoUrl={(v: string) => {
				set({ repo_url: v });
				row.field.flush();
			}}
		/>
		<ProjectInterview
			projectId={data.project.id}
			current={{
				name: row.data.name ?? '',
				project_role: row.data.project_role ?? '',
				description: row.data.description ?? '',
				outcome: row.data.outcome ?? ''
			}}
			currentTechnologies={technologies.map((t) => t.name ?? '').filter(Boolean)}
			onApply={(values) => {
				set(values);
				row.field.flush();
			}}
			onApplyTechnologies={(names) => technologiesRef?.addTechnologies(names)}
			onNoteSaved={refresh}
		/>
		<ProjectSuggestions
			kind="work_experience_project"
			projectId={data.project.id}
			currentSummary={row.data.description ?? ''}
			currentTechnologies={technologies.map((t) => t.name ?? '').filter(Boolean)}
			currentAchievement={row.data.outcome ?? ''}
			summaryLabel="Description"
			achievementLabel="Outcome"
			onApplySummary={(v) => {
				set({ description: v });
				row.field.flush();
			}}
			onApplyTechnologies={(names) => technologiesRef?.addTechnologies(names)}
			onApplyAchievement={applyDraftedAchievement}
		/>
	</Card>

	<Card padding="lg">
		<TechnologyChips
			bind:this={technologiesRef}
			resource="work_experience_project_technology"
			parentKey="work_experience_project_id"
			parentId={data.project.id}
			profileId={data.profileId}
			initial={technologies}
			templates={SITE_TEMPLATE_TAGS}
			onChanged={refresh}
		/>
	</Card>
</div>
