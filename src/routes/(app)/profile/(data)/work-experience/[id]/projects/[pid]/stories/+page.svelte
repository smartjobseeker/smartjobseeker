<script lang="ts">
	import type { PageData } from './$types';
	import Card from '../../../../../../../components/Card.svelte';
	import StoriesPanel from '../../../../../../components/StoriesPanel.svelte';

	let { data }: { data: PageData } = $props();
</script>

<Card padding="lg">
	<StoriesPanel
		profileId={data.profileId}
		kind="work_experience_project"
		subjectId={data.project.id}
		subjectName={data.project.name ?? ''}
		stories={data.stories}
		candidates={data.candidates}
	/>
</Card>
