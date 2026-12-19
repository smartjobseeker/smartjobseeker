<script lang="ts">
	/**
	 * Where a role shows, and what it shows there: featured on the site with
	 * its card, the CV versions it prints on, and the logo and banner the site
	 * uses. Details keeps what the role is; this tab is how it goes out.
	 *
	 * It writes the same row as Details, through the same PATCH. The two never
	 * hold the row at once (each tab is a route), and each write carries only
	 * the fields it changes, with the value it expects where it is a switch.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { roleDetailDep } from '#lib/project-detail.ts';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import VersionTags from '#lib/components/VersionTags.svelte';
	import FeaturedSwitch from '#lib/components/FeaturedSwitch.svelte';
	import FeaturedCardFields from '#lib/components/FeaturedCardFields.svelte';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import { featuringOf, shownOnTemplate } from '#lib/profile-visibility.ts';
	import { recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import { remountOnAppliedChange } from '#lib/components/applied-change-editors.ts';
	import Card from '../../../../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	// Seeded from `data` once, at mount. An agent's change mounts the page
	// again: the tag picker checks its own part (`stored`), and the featured
	// switch and card are checked here.
	remountOnAppliedChange(
		() =>
			!recordsEqual(featuringOf(data.experience), {
				featured: editFeatured,
				summary: editCardSummary,
				result: editCardResult
			})
	);
	const loaded = untrack(() => data);
	const loadedFeaturing = featuringOf(loaded.experience);
	const roleId = loaded.experience.id;

	let logoUrl = $state(loaded.logoUrl);
	let bannerUrl = $state(loaded.bannerUrl);
	let editTags = $state<string[]>(
		Array.isArray(loaded.experience.tags) ? (loaded.experience.tags as string[]) : []
	);

	/** One PATCH of the role's basics, failing with the endpoint's own words. */
	async function patch(body: Record<string, unknown>) {
		const response = await fetch(`/api/work-experience/${roleId}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ section: 'basic', ...body })
		});
		if (!response.ok) {
			const failed = await response.json().catch(() => ({}));
			throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
		}
	}

	// Saved the moment it flips, like the Site tags beside it, and put back if
	// the write fails, so the switch never shows a state that is not stored.
	let editFeatured = $state(loadedFeaturing.featured);
	let featuredError = $state<string | null>(null);

	async function saveFeatured(featured: boolean) {
		const before = editFeatured;
		editFeatured = featured;
		featuredError = null;
		try {
			// `expected` is what this page last saw, which the endpoint checks so
			// a stale tab cannot overwrite a newer value (see patchBody).
			await patch({ featured, expected: { featured: before } });
		} catch (e) {
			editFeatured = before;
			featuredError = e instanceof Error ? e.message : 'Could not save that';
		}
	}

	// The card's two lines, saved when a field is left, through the same
	// PATCH and the same stale-tab check as the switch above.
	let editCardSummary = $state(loadedFeaturing.summary);
	let editCardResult = $state(loadedFeaturing.result);
	let cardError = $state<string | null>(null);

	async function saveCard(change: {
		featured_summary?: string | null;
		featured_result?: string | null;
	}) {
		const before = {
			featured_summary: editCardSummary || null,
			featured_result: editCardResult || null
		};
		const expected = Object.fromEntries(
			Object.keys(change).map((k) => [k, before[k as keyof typeof before]])
		);
		if ('featured_summary' in change) editCardSummary = change.featured_summary ?? '';
		if ('featured_result' in change) editCardResult = change.featured_result ?? '';
		cardError = null;
		try {
			await patch({ ...change, expected });
		} catch (e) {
			editCardSummary = before.featured_summary ?? '';
			editCardResult = before.featured_result ?? '';
			cardError = e instanceof Error ? e.message : 'Could not save that';
		}
	}

	/** The header above the tabs shows the logo. */
	function logoChanged(url: string | null) {
		logoUrl = url;
		void invalidate(roleDetailDep(roleId));
	}
</script>

<div class="space-y-6">
	<Card padding="lg">
		<div class="max-w-xs">
			<FeaturedSwitch
				featured={editFeatured}
				onSite={shownOnTemplate(editTags, 'portfolio')}
				ontoggle={saveFeatured}
				entry="role"
			/>
			{#if featuredError}
				<p class="mt-1 text-xs text-red-500">{featuredError}</p>
			{/if}
			{#if editFeatured}
				<FeaturedCardFields
					summary={editCardSummary}
					result={editCardResult}
					fallbackSummary={firstSentence(String(data.experience.summary ?? ''))}
					fallbackResult={firstSentence(
						String(data.experience.work_experience_achievements[0]?.description ?? '')
					)}
					onsave={saveCard}
					error={cardError}
				/>
			{/if}
		</div>
		<VersionTags
			bind:tags={editTags}
			apiUrl={`/api/work-experience/${roleId}`}
			section="basic"
			stored={data.experience.tags}
			embedded
		/>
	</Card>

	<Card padding="lg">
		<h2 class="mb-2 text-lg font-semibold text-[var(--dash-text)]">Portfolio Images</h2>
		<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
			These images are used for your portfolio display. They are not required for job search or
			scoring.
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
</div>
