<script lang="ts">
	/**
	 * Where a side project shows, and what it shows there: the Resume, CV and
	 * Site switches, the featured card, and the logo on its featured slide.
	 * Details keeps what the project is and Materials what there is about it;
	 * this tab is how it goes out. The screenshots, though they go out too, are
	 * on Materials with the project's other files and pictures.
	 *
	 * Each write is a PATCH of the fields it changes, with the values this page
	 * last saw as `expected`, so a stale tab is refused rather than writing over
	 * a newer value. Every write re-reads the layout's row, which is what the
	 * tab is built from the next time it is opened.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate, refreshAll } from '$app/navigation';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { projectDetailDep } from '#lib/project-detail.ts';
	import { firstSentence } from '#lib/components/PortfolioSite/showcase/work-slides.ts';
	import ProjectLogo from '../../../../components/ProjectLogo.svelte';
	import ProjectVisibility from '../../../../components/ProjectVisibility.svelte';

	let { data }: { data: PageData } = $props();

	// The values below start from `data` once, at mount, and are the page's own
	// from then on. A proposal applied from the chat panel mounts it again.
	remountOnAppliedChange();
	const loaded = untrack(() => data);

	const projectId = $derived(data.project.id);

	function refresh() {
		void invalidate(projectDetailDep('side_project', projectId));
	}

	async function patch(body: Record<string, unknown>) {
		const response = await fetch(`/api/side-project/${projectId}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ section: 'basic', ...body })
		});
		if (!response.ok) {
			const failed = await response.json().catch(() => ({}));
			throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
		}
		refresh();
	}

	let logoUrl = $state(loaded.logoUrl);
	let error = $state<string | null>(null);

	/**
	 * The switches' and the version tags' one write, against the tags this page
	 * last saw so a stale tab is refused rather than dropping a tag.
	 */
	let tags = $state<string[]>(
		Array.isArray(loaded.project.tags) ? (loaded.project.tags as string[]) : []
	);

	async function saveTags(next: string[]) {
		error = null;
		try {
			await patch({
				tags: next.length > 0 ? next : null,
				expected: { tags: tags.length > 0 ? tags : null }
			});
			tags = next;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not save that';
			throw e;
		}
	}

	// Saved the moment it flips, like the Site switch it pairs with, and put
	// back if the write fails, so the switch never shows a state that is not
	// stored.
	let featured = $state(loaded.project.featured === true);

	async function saveFeatured(next: boolean) {
		const before = featured;
		featured = next;
		error = null;
		try {
			await patch({ featured: next, expected: { featured: before } });
		} catch (e) {
			featured = before;
			error = e instanceof Error ? e.message : 'Could not save that';
		}
	}

	// The card's two lines, saved when a field is left.
	let cardSummary = $state(String(loaded.project.featured_summary ?? ''));
	let cardResult = $state(String(loaded.project.featured_result ?? ''));

	async function saveCard(change: {
		featured_summary?: string | null;
		featured_result?: string | null;
	}) {
		const before = {
			featured_summary: cardSummary || null,
			featured_result: cardResult || null
		};
		const expected = Object.fromEntries(
			Object.keys(change).map((k) => [k, before[k as keyof typeof before]])
		);
		if ('featured_summary' in change) cardSummary = change.featured_summary ?? '';
		if ('featured_result' in change) cardResult = change.featured_result ?? '';
		error = null;
		try {
			await patch({ ...change, expected });
		} catch (e) {
			cardSummary = before.featured_summary ?? '';
			cardResult = before.featured_result ?? '';
			error = e instanceof Error ? e.message : 'Could not save that';
		}
	}

	/** What the card prints with a line left empty: see FeaturedCardFields. */
	const fallbackSummary = $derived(
		firstSentence(String(data.project.summary || data.project.description || ''))
	);
	const fallbackResult = $derived(
		firstSentence(
			data.project.outcome || data.project.side_project_achievements?.[0]?.description || ''
		)
	);
</script>

<div class="space-y-6">
	<ProjectVisibility
		{tags}
		onTags={saveTags}
		{featured}
		onFeatured={saveFeatured}
		{cardSummary}
		{cardResult}
		{fallbackSummary}
		{fallbackResult}
		onCard={saveCard}
		{error}
	/>

	<ProjectLogo
		entityType="side_project"
		entityId={data.project.id}
		bind:logoUrl
		logoNote="The logo goes on the project's slide when it is featured on your site."
		onChanged={() => void refreshAll()}
	/>
</div>
