<script lang="ts">
	/**
	 * Where a role project shows, and what it shows there: the Resume, CV and
	 * Site switches, the featured card, and the logo on its featured slide.
	 * Details keeps what the project is and Materials what there is about it;
	 * this tab is how it goes out. The screenshots, though they go out too, are
	 * on Materials with the project's other files and pictures.
	 *
	 * It writes the same row as Details, through its own `sectionRows` store
	 * with the project as its one row. The two never hold the row at once (each
	 * tab is a route), and a PATCH carries only the fields it changed, each with
	 * the value it expects, so neither can write back the other's older copy.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate, refreshAll } from '$app/navigation';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import { sectionRows } from '#lib/components/section-rows.svelte.ts';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import ProjectLogo from '../../../../../../components/ProjectLogo.svelte';
	import ProjectVisibility from '../../../../../../components/ProjectVisibility.svelte';
	import {
		blankProject,
		projectBody,
		projectIsWorthCreating,
		toProjectData,
		type ProjectData
	} from '../../../../../../components/work-experience-projects';

	let { data }: { data: PageData } = $props();

	/** Re-read the layout's row once a save lands, so the other tabs see it. */
	function refresh() {
		void invalidate(projectDetailDep('work_experience_project', data.project.id));
	}

	remountOnAppliedChange(() => store.behind([data.project]));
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

	let logoUrl = $state(loaded.logoUrl);

	// Written through the row's own save and flushed at once: a switch has no
	// next keystroke to carry it.
	function save(patch: Partial<ProjectData>) {
		store.update(row, patch);
		row.field.flush();
	}
</script>

<div class="space-y-6">
	<ProjectVisibility
		tags={row.data.tags}
		onTags={async (tags) => save({ tags })}
		featured={row.data.featured}
		onFeatured={(featured) => save({ featured })}
		cardSummary={row.data.featured_summary}
		cardResult={row.data.featured_result}
		fallbackSummary={firstSentence(row.data.summary || row.data.description)}
		fallbackResult={firstSentence(row.data.outcome)}
		onCard={(patch) =>
			save({
				...('featured_summary' in patch ? { featured_summary: patch.featured_summary ?? '' } : {}),
				...('featured_result' in patch ? { featured_result: patch.featured_result ?? '' } : {})
			})}
	/>

	<ProjectLogo
		entityType="work_experience_project"
		entityId={data.project.id}
		bind:logoUrl
		logoNote="The logo goes on the project's slide when it is featured on your site, in place of the employer's."
		onChanged={() => void refreshAll()}
	/>
</div>
