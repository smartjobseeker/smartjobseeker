<script lang="ts">
	// Whether the site is live, and the form that publishes it or takes it down.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGlobe } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	let themes = $derived(data.themes);
	let isPublished = $derived(!!data.publishedThemeId && !!data.publishedVersionId);
	let publishedTheme = $derived(data.themes.find((t) => t.id === data.publishedThemeId));
	let publishedVersion = $derived(data.versions.find((v) => v.id === data.publishedVersionId));
	let siteUrl = $derived(`/p/${data.profileSlug}/portfolio`);
</script>

<!--
	Publishing is the two pointers, so this block is the whole of it: pick a
	theme and a version, or take it down. The URL is only shown when it
	actually resolves — the route serves 404 unless both are set.
-->
<Card class="mb-6">
	<div class="p-4">
		<h2 class="mb-1 flex items-center gap-2 font-medium text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faGlobe} class="h-4 w-4" />
			{isPublished ? 'Your site is live' : 'Publish your site'}
		</h2>

		{#if isPublished}
			<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
				<a
					href={siteUrl}
					target="_blank"
					rel="noopener external"
					class="text-[var(--dash-primary)] underline"
				>
					{siteUrl}
				</a>
				· showing <strong>{publishedTheme?.name ?? 'a theme'}</strong>
				with version <strong>{publishedVersion?.name ?? '—'}</strong>
			</p>
			{#if !data.canIndex}
				<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
					Anyone with the link can open it. Being found in search engines comes with a paid plan.
				</p>
			{/if}
		{:else if themes.length === 0 || data.versions.length === 0}
			<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
				{themes.length === 0
					? 'Create a theme first — a site needs something to dress it.'
					: 'You need at least one saved profile version to publish.'}
			</p>
		{:else}
			<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
				Choose what the world sees at <code class="text-xs">{siteUrl}</code>.
			</p>
		{/if}

		{#if themes.length > 0 && data.versions.length > 0}
			<form
				method="POST"
				action="?/publish"
				use:enhance
				class="flex flex-col gap-3 sm:flex-row sm:items-end"
			>
				<label class="flex-1">
					<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Theme</span>
					<select
						name="themeId"
						class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
					>
						{#each themes as t (t.id)}
							<option value={t.id} selected={t.id === data.publishedThemeId}>{t.name}</option>
						{/each}
					</select>
				</label>
				<label class="flex-1">
					<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Version</span>
					<select
						name="versionId"
						class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
					>
						{#each data.versions as v (v.id)}
							<option value={v.id} selected={v.id === data.publishedVersionId}>{v.name}</option>
						{/each}
					</select>
				</label>
				<button
					type="submit"
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white hover:bg-[var(--dash-primary-hover)]"
				>
					{isPublished ? 'Update' : 'Publish'}
				</button>
			</form>

			{#if isPublished}
				<form method="POST" action="?/unpublish" use:enhance class="mt-3">
					<button
						type="submit"
						class="text-sm text-[var(--dash-text-secondary)] underline hover:text-red-600"
					>
						Take the site down
					</button>
				</form>
			{/if}
		{/if}
	</div>
</Card>
