<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGlobe, faPalette, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../components/SectionHeader.svelte';
	import EmptyState from '../components/EmptyState.svelte';
	import ConfirmModal from '../components/ConfirmModal.svelte';
	import Card from '../../components/Card.svelte';
	import { resolve } from '$app/paths';
	import MediaPicker from '#lib/components/media/MediaPicker.svelte';
	import { THEME_MEDIA_SLOTS, type ThemeMediaSlot } from '#lib/media-library.ts';
	import FeaturedOrder from './FeaturedOrder.svelte';
	import PublishCard from './PublishCard.svelte';
	import ThemeCard from './ThemeCard.svelte';
	import { themeEditor } from './theme-editor.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let themes = $derived(data.themes);

	let showAddForm = $state(false);
	let newName = $state('');
	let renamingId = $state<number | null>(null);
	let renameValue = $state('');
	let deleteId = $state<number | null>(null);
	let deleteForm = $state<HTMLFormElement | null>(null);

	const editor = themeEditor(() => data.themes);

	/** The theme slot the library picker is open for, if any. */
	let pickerFor = $state<{ themeId: number; slot: ThemeMediaSlot } | null>(null);
</script>

<svelte:head><title>Portfolio Site</title></svelte:head>

<div class="mx-auto max-w-4xl px-4 py-6">
	<SectionHeader
		title="Portfolio Site"
		icon={faGlobe}
		showAddButton={!showAddForm}
		addLabel="New Theme"
		onAdd={() => (showAddForm = true)}
	/>

	<PublishCard {data} />

	<FeaturedOrder featuredOrder={data.featuredOrder} />

	<!--
		Said once, where someone is about to publish: the site renders what the
		profile can fill, and the reflective half of a portfolio has no column
		to be written in yet.
	-->
	<div
		class="mb-6 flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/40"
	>
		<FontAwesomeIcon icon={faTriangleExclamation} class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
		<p class="text-[var(--dash-text-secondary)]">
			The site shows what your profile holds: experience, projects, skills, education, references.
			The reflective sections a portfolio usually carries — ideal company, five-year vision, what
			excites you — have nowhere in the profile to be written yet, so they are not on it.
		</p>
	</div>

	<!-- Texts of the site alone, so their page has no tab under Profile Data. -->
	<p class="mb-6 text-sm text-[var(--dash-text-secondary)]">
		Two short lists are only for this site: your highlights, and the services you offer.
		<a
			href={resolve('/(app)/profile/(data)/highlights')}
			class="text-[var(--dash-primary)] underline"
		>
			Edit highlights and services
		</a>
	</p>

	<!-- Private link: the other way out, and it belongs where links live. -->
	<p class="mb-6 text-sm text-[var(--dash-text-secondary)]">
		Want to show it to one person instead of the world? Mint a
		<a href={resolve('profile/share')} class="text-[var(--dash-primary)] underline">share link</a>
		with the format set to Portfolio — it renders the same theme behind a token. With a private CV page,
		that link is also what opens the CV page.
	</p>

	{#if form && 'error' in form && form.error}
		<div class="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
			{form.error}
		</div>
	{/if}

	{#if showAddForm}
		<Card>
			<form
				method="POST"
				action="?/create"
				use:enhance={() =>
					async ({ update }) => {
						await update();
						showAddForm = false;
						newName = '';
					}}
				class="flex flex-col gap-3 p-4 sm:flex-row sm:items-end"
			>
				<label class="flex-1">
					<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Theme name</span>
					<input
						name="name"
						bind:value={newName}
						required
						placeholder="e.g. Minimal"
						class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
					/>
				</label>
				<div class="flex gap-2">
					<button
						type="submit"
						class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white hover:bg-[var(--dash-primary-hover)]"
					>
						Create
					</button>
					<button
						type="button"
						onclick={() => (showAddForm = false)}
						class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text-secondary)]"
					>
						Cancel
					</button>
				</div>
			</form>
		</Card>
	{/if}

	{#if themes.length === 0 && !showAddForm}
		<EmptyState
			icon={faPalette}
			title="No portfolio themes yet"
			description="A theme holds the colours, fonts, images and section order your public site uses. Create one to start designing."
			actionLabel="New Theme"
			onAction={() => (showAddForm = true)}
		/>
	{/if}

	<div class="mt-4 flex flex-col gap-3">
		{#each themes as theme (theme.id)}
			<ThemeCard
				{theme}
				{editor}
				layouts={data.layouts}
				fonts={data.fonts}
				bind:renamingId
				bind:renameValue
				onDelete={() => (deleteId = theme.id)}
				onPick={(slot) => (pickerFor = { themeId: theme.id, slot })}
			/>
		{/each}
	</div>
</div>

{#if pickerFor}
	{@const target = pickerFor}
	<MediaPicker
		title={THEME_MEDIA_SLOTS[target.slot].label}
		kind={THEME_MEDIA_SLOTS[target.slot].kind}
		aspect={'aspect' in THEME_MEDIA_SLOTS[target.slot]
			? (THEME_MEDIA_SLOTS[target.slot] as { aspect: number }).aspect
			: null}
		onpick={(itemId, crop) => editor.pickAsset(target.themeId, target.slot, itemId, crop)}
		onclose={() => (pickerFor = null)}
	/>
{/if}

<!--
	The confirm dialog cannot submit by itself — it takes a callback, not a
	form — so the actual POST lives here and the dialog asks it to submit.
	Kept outside the {#each} so there is one of it rather than one per theme.
-->
<ConfirmModal
	isOpen={deleteId !== null}
	title="Delete theme"
	message={`Delete "${themes.find((t) => t.id === deleteId)?.name ?? 'this theme'}"? Its images stay in your files until the next cleanup.`}
	confirmLabel="Delete"
	onCancel={() => (deleteId = null)}
	onConfirm={() => deleteForm?.requestSubmit()}
/>
<form
	bind:this={deleteForm}
	method="POST"
	action="?/delete"
	use:enhance={() =>
		async ({ update }) => {
			await update();
			deleteId = null;
		}}
	class="hidden"
>
	<input type="hidden" name="themeId" value={deleteId ?? ''} />
</form>
