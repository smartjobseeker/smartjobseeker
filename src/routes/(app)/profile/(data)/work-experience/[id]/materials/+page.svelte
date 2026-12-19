<script lang="ts">
	/**
	 * A role's Materials: what there is about the job beyond what it is. Its
	 * pictures first, the company's logo and banner, then the pages about it
	 * that are not the company's own site. Every picture of a role or a project
	 * is on its Materials tab, ahead of the rest, so there is one place to look
	 * for them; a role project's tab also holds its files, last.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { roleDetailDep } from '#lib/project-detail.ts';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import Card from '../../../../../components/Card.svelte';
	import RelatedLinks from '../../../../components/RelatedLinks.svelte';

	let { data }: { data: PageData } = $props();

	const loaded = untrack(() => data);
	const roleId = loaded.role.id;

	let logoUrl = $state(loaded.logoUrl);
	let bannerUrl = $state(loaded.bannerUrl);

	/** The header above the tabs shows the logo. */
	function logoChanged(url: string | null) {
		logoUrl = url;
		void invalidate(roleDetailDep(roleId));
	}
</script>

<div class="space-y-6">
	<Card padding="lg">
		<h2 class="mb-2 text-lg font-semibold text-[var(--dash-text)]">Logo and banner</h2>
		<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
			The logo goes on this role's slide on your site, and on its projects' slides when they have no
			logo of their own. Neither picture is needed for the job search.
		</p>
		<div class="flex gap-6">
			<div class="max-w-xs">
				<MediaUpload
					entityType="work_experience"
					entityId={roleId}
					field="logo"
					currentUrl={logoUrl}
					label="Company Logo"
					showHint={false}
					onUpload={logoChanged}
					onDelete={() => logoChanged(null)}
				/>
			</div>
			<div class="flex-1">
				<MediaUpload
					entityType="work_experience"
					entityId={roleId}
					field="banner"
					currentUrl={bannerUrl}
					label="Company Banner"
					showHint={false}
					onUpload={(url) => (bannerUrl = url)}
					onDelete={() => (bannerUrl = null)}
				/>
			</div>
		</div>
		<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">JPEG, PNG, WebP, or GIF. Max 5MB.</p>
	</Card>

	<Card padding="lg">
		<RelatedLinks
			kind="work_experience"
			id={roleId}
			onChanged={() => void invalidate(roleDetailDep(roleId))}
		/>
	</Card>
</div>
