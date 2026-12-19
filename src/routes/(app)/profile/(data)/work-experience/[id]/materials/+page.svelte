<script lang="ts">
	/**
	 * A role's Materials: what there is about the job beyond what it is. For now
	 * the pages about it that are not the company's own site. A role project's
	 * Materials tab also holds its files and screenshots; a role has neither yet.
	 */
	import type { PageData } from './$types';
	import { invalidate } from '$app/navigation';
	import { roleDetailDep } from '#lib/project-detail.ts';
	import Card from '../../../../../components/Card.svelte';
	import RelatedLinks from '../../../../components/RelatedLinks.svelte';

	let { data }: { data: PageData } = $props();
</script>

<Card padding="lg">
	<RelatedLinks
		kind="work_experience"
		id={data.role.id}
		onChanged={() => void invalidate(roleDetailDep(data.role.id))}
	/>
</Card>
