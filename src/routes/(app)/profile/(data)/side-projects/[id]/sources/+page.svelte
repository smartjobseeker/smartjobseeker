<script lang="ts">
	/**
	 * A side project's Materials: what there is about the project beyond what
	 * it is, in this order: its pictures (the logo and the screenshots the
	 * portfolio site shows, in one card), the pages about it that aren't its own site, and
	 * the files, code and notes the AI reads. Kept off the Details tab, which
	 * holds what the project is.
	 *
	 * The path stays `/sources` from when the tab held the files alone, so the
	 * links already out there keep working.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate, refreshAll } from '$app/navigation';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import Card from '../../../../../components/Card.svelte';
	import ProjectImages from '../../../../components/ProjectImages.svelte';
	import ProjectSourcesPanel from '../../../../components/ProjectSourcesPanel.svelte';
	import RelatedLinks from '../../../../components/RelatedLinks.svelte';

	let { data }: { data: PageData } = $props();

	// Seeded once: the pictures card keeps it from then on, and reports a change.
	let logoUrl = $state(untrack(() => data.logoUrl));
</script>

<div class="space-y-6">
	<ProjectImages
		entityType="side_project"
		entityId={data.project.id}
		images={data.images}
		bind:logoUrl
		logoNote="The logo goes on the project's slide when it is featured on your site."
		onChanged={() => void refreshAll()}
	/>

	<Card padding="lg">
		<RelatedLinks
			kind="side_project"
			id={data.project.id}
			onChanged={() => void invalidate(projectDetailDep('side_project', data.project.id))}
		/>
	</Card>

	<Card padding="lg">
		<ProjectSourcesPanel
			profileId={data.profileId}
			sideProjectId={data.project.id}
			repoUrl={data.project.repo_url}
			documents={data.documents}
		/>
	</Card>
</div>
