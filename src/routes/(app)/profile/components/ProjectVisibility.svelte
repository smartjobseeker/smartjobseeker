<script lang="ts">
	/**
	 * Where a project shows: the Resume, CV and Site switches, the Featured
	 * switch and its card lines, and the versions it is tagged for.
	 *
	 * Shared by both project editors. Since 2026-12 a role's projects print on
	 * the documents too (planning/ROLE-PROJECT-PARITY.md), so a role project
	 * has every switch a side project has.
	 *
	 * The caller writes everything, through its own save: `onTags` for the
	 * switches and the version tags alike, so the two never hold different
	 * copies of one array. The version tags editor is mounted again whenever
	 * the saved tags change, which is how it learns about a switch flipped
	 * beside it.
	 */
	import ShowOnSwitches from '#lib/components/ShowOnSwitches.svelte';
	import FeaturedSwitch from '#lib/components/FeaturedSwitch.svelte';
	import FeaturedCardFields from '#lib/components/FeaturedCardFields.svelte';
	import VersionTags from '#lib/components/VersionTags.svelte';
	import { setShownOn, shownOnTemplate } from '#lib/profile-visibility.ts';
	import Card from '../../components/Card.svelte';

	type CardPatch = { featured_summary?: string | null; featured_result?: string | null };

	interface Props {
		/** The tags as saved: the switches and any version slugs. */
		tags: string[];
		onTags: (tags: string[]) => Promise<void>;
		featured: boolean;
		onFeatured: (featured: boolean) => void;
		cardSummary: string;
		cardResult: string;
		/** What the card prints with a line empty: see FeaturedCardFields. */
		fallbackSummary: string | null;
		fallbackResult: string | null;
		onCard: (patch: CardPatch) => void;
		/** A failed write, said under the switches. */
		error?: string | null;
	}

	let {
		tags,
		onTags,
		featured,
		onFeatured,
		cardSummary,
		cardResult,
		fallbackSummary,
		fallbackResult,
		onCard,
		error = null
	}: Props = $props();

	const savedKey = $derived(JSON.stringify(tags));
</script>

<Card padding="lg">
	<h2 class="mb-1 text-lg font-semibold text-[var(--dash-text)]">Where it shows</h2>
	<div class="max-w-xs">
		<ShowOnSwitches
			{tags}
			ontoggle={(template, shown) => void onTags(setShownOn(tags, template, shown))}
		/>
		<FeaturedSwitch {featured} onSite={shownOnTemplate(tags, 'portfolio')} ontoggle={onFeatured} />
		{#if error}
			<p class="mt-1 text-xs text-red-500">{error}</p>
		{/if}
		{#if featured}
			<FeaturedCardFields
				summary={cardSummary}
				result={cardResult}
				{fallbackSummary}
				{fallbackResult}
				onsave={onCard}
			/>
		{/if}
	</div>
	{#key savedKey}
		<VersionTags tags={[...tags]} onSave={onTags} embedded />
	{/key}
</Card>
