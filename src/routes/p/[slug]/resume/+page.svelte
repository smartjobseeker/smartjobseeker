<script lang="ts">
	import type { PageData } from './$types';
	import { ProfileDisplay } from '#lib/components/ProfileDisplay/index.ts';
	import StructuredResume from '#lib/components/StructuredResume/StructuredResume.svelte';
	import ResumeScreenScale from '#lib/components/ResumeScreenScale.svelte';

	let { data }: { data: PageData } = $props();
</script>

<ResumeScreenScale>
	{#if data.profile}
		{#if data.template}
			<StructuredResume
				profile={data.profile}
				config={data.template.config}
				type="resume"
				versionId={data.versionId}
				locale={data.locale}
			/>
		{:else}
			<ProfileDisplay
				profile={data.profile}
				type="resume"
				versionId={data.versionId}
				locale={data.locale}
			/>
		{/if}
	{/if}
</ResumeScreenScale>
