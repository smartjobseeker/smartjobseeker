<script lang="ts">
	import type { PageData } from './$types';
	import Card from '../../../../../components/Card.svelte';
	import StoriesPanel from '../../../../components/StoriesPanel.svelte';

	let { data }: { data: PageData } = $props();
</script>

<!-- The role's own stories (team and behavioural ones, which belong to the
     role rather than one project in it) and its projects'. -->
<Card padding="lg">
	<StoriesPanel
		profileId={data.profileId}
		kind="work_experience"
		subjectId={data.role.id}
		subjectName={data.role.position || data.role.name || ''}
		stories={data.stories}
		candidates={data.candidates}
		fromProjects={data.fromProjects}
	/>
</Card>
