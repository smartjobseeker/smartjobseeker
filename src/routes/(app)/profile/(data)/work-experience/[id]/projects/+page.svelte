<script lang="ts">
	import type { PageData } from './$types';
	import { invalidate } from '$app/navigation';
	import { roleDetailDep } from '#lib/project-detail.ts';
	import Card from '../../../../../components/Card.svelte';
	import WorkExperienceProjects from '../../../../components/WorkExperienceProjects.svelte';

	let { data }: { data: PageData } = $props();
</script>

<Card padding="lg">
	<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
		Specific projects you worked on at {data.role.name || 'this company'}. Each opens its own page,
		with its details, technologies and any source or notes you attach to it.
	</p>
	<!-- Keyed on the role: the list seeds its store once. -->
	{#key data.role.id}
		<WorkExperienceProjects
			workExperienceId={data.role.id}
			projects={data.projects}
			profileId={data.profileId}
			onChanged={() => void invalidate(roleDetailDep(data.role.id))}
		/>
	{/key}
</Card>
