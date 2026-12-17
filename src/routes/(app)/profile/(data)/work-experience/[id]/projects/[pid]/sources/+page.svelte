<script lang="ts">
	import type { PageData } from './$types';
	import type { ResolvedPathname } from '$app/types';
	import { resolve } from '$app/paths';
	import Card from '../../../../../../../components/Card.svelte';
	import ProjectSourcesPanel from '../../../../../../components/ProjectSourcesPanel.svelte';

	let { data }: { data: PageData } = $props();

	const screenshotsHref = $derived(
		`${resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]/visibility', {
			id: String(data.experience.id),
			pid: String(data.project.id)
		})}#screenshots` as ResolvedPathname
	);
</script>

<Card padding="lg">
	<ProjectSourcesPanel
		profileId={data.profileId}
		workExperienceProjectId={data.project.id}
		repoUrl={data.project.repo_url}
		documents={data.documents}
		{screenshotsHref}
	/>
</Card>
