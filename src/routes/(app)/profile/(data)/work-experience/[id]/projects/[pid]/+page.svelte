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
	import { invalidate, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import ProjectRepoFetch from '#lib/components/ProjectRepoFetch.svelte';
	import ProjectSuggestions from '#lib/components/ProjectSuggestions.svelte';
	import ProjectInterview from '#lib/components/ProjectInterview.svelte';
	import { sectionRows } from '#lib/components/section-rows.svelte.ts';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { SITE_TEMPLATE_TAGS } from '#lib/profile-visibility.ts';
	import Card from '../../../../../../components/Card.svelte';
	import TechnologyChips from '../../../../../components/TechnologyChips.svelte';
	import ProjectSourcesPointer from '../../../../../components/ProjectSourcesPointer.svelte';
	import ProjectLinkFields from '../../../../../components/ProjectLinkFields.svelte';
	import ProjectImages from '../../../../../components/ProjectImages.svelte';
	import ProjectVisibility from '../../../../../components/ProjectVisibility.svelte';
	import RelatedLinks from '../../../../../components/RelatedLinks.svelte';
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
	// mount, and own the row from then on. A change applied by an agent is the
	// one thing that changes it under an open editor, and that mounts the page
	// again: from the chat panel at once, from anywhere else once this page is
	// behind it.
	remountOnAppliedChange(
		() => store.behind([data.project]) || (technologiesRef?.behind() ?? false)
	);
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

	function set(patch: Partial<ProjectData>) {
		store.update(row, patch);
	}

	/** The chips component owns its own store, so proposals reach it by ref. */
	let technologiesRef = $state<{
		addTechnologies: (names: string[]) => void;
		behind: () => boolean;
	} | null>(null);

	let logoUrl = $state(loaded.logoUrl);

	/**
	 * An answered question lands in `outcome`, whose placeholder is literally
	 * "What changed because of it?": a role project keeps its result as one
	 * text, and that field is the same idea as a side project's achievements.
	 * Appended rather than replaced: a role's project can have more than one
	 * thing worth saying, and silently overwriting what is there would be the
	 * worse failure.
	 */
	function applyDraftedAchievement(achievement: string) {
		const current = (row.data.outcome ?? '').trim();
		set({ outcome: current ? `${current}\n${achievement}` : achievement });
		row.field.flush();
	}

	/** Write the tags through the row's own save, and wait for it to land. */
	async function saveTags(tags: string[]) {
		set({ tags });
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
				<ProjectLinkFields
					idPrefix="proj"
					bind:url={() => row.data.url, (v) => set({ url: v })}
					bind:repoUrl={() => row.data.repo_url, (v) => set({ repo_url: v })}
					bind:startDate={() => row.data.start_date, (v) => set({ start_date: v })}
					bind:endDate={() => row.data.end_date, (v) => set({ end_date: v })}
					onblur={row.field.flush}
				/>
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
		<RelatedLinks kind="work_experience_project" id={data.project.id} />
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

	<ProjectImages
		entityType="work_experience_project"
		entityId={data.project.id}
		bind:logoUrl
		images={data.images}
		logoNote="The logo goes on the project's slide when it is featured on your site, in place of the employer's."
		onChanged={() => void refreshAll()}
	/>

	<!--
		Written through the row's own save, like every field above, and flushed
		at once: a switch has no next keystroke to carry it.
	-->
	<ProjectVisibility
		tags={row.data.tags}
		onTags={saveTags}
		featured={row.data.featured}
		onFeatured={(featured) => {
			set({ featured });
			row.field.flush();
		}}
		cardSummary={row.data.featured_summary}
		cardResult={row.data.featured_result}
		fallbackSummary={firstSentence(row.data.description)}
		fallbackResult={firstSentence(row.data.outcome)}
		onCard={(patch) => {
			set({
				...('featured_summary' in patch ? { featured_summary: patch.featured_summary ?? '' } : {}),
				...('featured_result' in patch ? { featured_result: patch.featured_result ?? '' } : {})
			});
			row.field.flush();
		}}
	/>
</div>
