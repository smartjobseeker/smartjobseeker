<script lang="ts">
	/*
	 * A public resume or CV: the template the link asks for, or the built-in
	 * layout. The one place that picks the renderer, for /p/[slug]/resume, /cv
	 * and a share link.
	 */
	import type { ComponentProps } from 'svelte';
	import { ProfileDisplay } from '#lib/components/ProfileDisplay/index.ts';
	import StructuredResume from '#lib/components/StructuredResume/StructuredResume.svelte';
	import type { ResumeTemplateConfig } from '#lib/resume-templates.ts';

	interface Props {
		profile: ComponentProps<typeof ProfileDisplay>['profile'] &
			ComponentProps<typeof StructuredResume>['profile'];
		/** A DB template, or null for the built-in layout. */
		template?: { config: ResumeTemplateConfig } | null;
		type: string | null;
		versionId?: number | null;
		locale?: string | null;
	}

	let { profile, template = null, type, versionId = null, locale = null }: Props = $props();
</script>

{#if template}
	<StructuredResume {profile} config={template.config} {type} {versionId} {locale} />
{:else}
	<ProfileDisplay {profile} {type} {versionId} {locale} />
{/if}
