<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { deserialize, enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowDown,
		faArrowUp,
		faBriefcase,
		faGlobe,
		faLightbulb,
		faListOl,
		faImage,
		faPalette,
		faPencil,
		faTrash,
		faTriangleExclamation,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../components/SectionHeader.svelte';
	import EmptyState from '../components/EmptyState.svelte';
	import ConfirmModal from '../components/ConfirmModal.svelte';
	import Card from '../../components/Card.svelte';
	import ReorderableList from '../components/ReorderableList.svelte';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import { assetUrl } from '#lib/presentation-templates.ts';
	import MediaPicker from '#lib/components/media/MediaPicker.svelte';
	import { THEME_MEDIA_SLOTS, type Crop, type ThemeMediaSlot } from '#lib/media-library.ts';
	import {
		ACHIEVEMENTS_PER_ROLE_OPTIONS,
		BRIEF_ROLES_AFTER_YEARS_OPTIONS,
		careerDetail,
		defaultSections,
		PALETTE_ROLE_LABELS,
		PALETTE_ROLES,
		resolvePalette,
		themeLayout,
		themeSections,
		type PortfolioLayout,
		type PortfolioSection
	} from '#lib/portfolio-themes.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let themes = $derived(data.themes);
	let isPublished = $derived(!!data.publishedThemeId && !!data.publishedVersionId);
	let publishedTheme = $derived(data.themes.find((t) => t.id === data.publishedThemeId));
	let publishedVersion = $derived(data.versions.find((v) => v.id === data.publishedVersionId));
	let siteUrl = $derived(`/p/${data.profileSlug}/portfolio`);

	let featuredOrder = $derived(data.featuredOrder);
	let reorderingFeatured = $state(false);

	const FEATURED_KIND_LABELS = {
		experience: 'Role',
		role: 'Project',
		side: 'Side project'
	} as const;

	let showAddForm = $state(false);
	let newName = $state('');
	let editingId = $state<number | null>(null);
	let renamingId = $state<number | null>(null);
	let renameValue = $state('');
	let deleteId = $state<number | null>(null);
	let deleteForm = $state<HTMLFormElement | null>(null);

	/**
	 * The editor's state while it is open.
	 *
	 * Keyed by theme so opening a second editor does not inherit the first
	 * theme's order, and seeded from the stored config through the same
	 * `themeSections` the renderer will use — an editor that disagreed with the
	 * renderer about the default would show an order the site does not have.
	 *
	 * These are the authority for what the form submits, which is why every
	 * form here suppresses the reset that `use:enhance` does by default (see
	 * `keepState`). Svelte sets `checked` and `value` as DOM *properties*, so a
	 * `form.reset()` restores the HTML defaults instead: every checkbox
	 * unticked and a colour input at #000000. That is invisible on screen for
	 * one beat and then real — the next save writes `sections: []` and a black
	 * accent over the theme the person had just saved.
	 */
	let orderDraft = $state<Record<number, PortfolioSection[]>>({});
	let enabledDraft = $state<Record<number, SvelteSet<PortfolioSection>>>({});
	let accentDraft = $state<Record<number, string>>({});
	let layoutDraft = $state<Record<number, PortfolioLayout>>({});

	const DEFAULT_ACCENT = '#2563eb';

	/**
	 * Submit without letting SvelteKit reset the form afterwards, and re-seed
	 * the editor from what came back so it shows what was actually stored.
	 */
	function keepState(themeId: number) {
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			const fresh = data.themes.find((t) => t.id === themeId);
			if (fresh && editingId === themeId) seed(fresh);
		};
	}

	const SECTION_LABELS: Record<string, string> = {
		header: 'Header',
		summary: 'Summary',
		featured: 'Selected work',
		highlights: 'Highlights',
		work: 'Work experience',
		projects: 'Projects',
		sideProjects: 'Side projects',
		skills: 'Skills',
		education: 'Education',
		certificates: 'Certificates',
		languages: 'Languages',
		references: 'References',
		about: 'About me'
	};

	const ASSET_SLOTS = [
		{ key: 'logo', label: 'Logo', hint: 'Shown in the site header.' },
		{ key: 'hero', label: 'Hero image', hint: 'Wide image behind the header.' },
		{ key: 'ogImage', label: 'Social preview', hint: 'Image used when the link is shared.' },
		{ key: 'favicon', label: 'Favicon', hint: 'The browser tab icon.' },
		{
			key: 'photo',
			label: 'Photo',
			hint: 'Beside the About me (showcase). Without one, your profile photo.'
		},
		{ key: 'thumbnail', label: 'Thumbnail', hint: 'Shown in this list.' }
	] as const;

	/** The theme slot the library picker is open for, if any. */
	let pickerFor = $state<{ themeId: number; slot: ThemeMediaSlot } | null>(null);

	/**
	 * Fill a slot from the library. Posted to the page's own action rather than
	 * a separate endpoint, so the ownership checks the other image actions make
	 * are the same code.
	 */
	async function pickAsset(
		themeId: number,
		slot: ThemeMediaSlot,
		itemId: number,
		crop: Crop | null
	) {
		const body = new FormData();
		body.set('themeId', String(themeId));
		body.set('slot', slot);
		body.set('itemId', String(itemId));
		if (crop) body.set('crop', JSON.stringify(crop));
		const response = await fetch('?/pickAsset', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type === 'failure') {
			throw new Error(
				String(
					(result.data as { error?: string } | undefined)?.error ?? 'Could not use that picture'
				)
			);
		}
		if (result.type === 'error') throw new Error('Could not use that picture');
		await refreshAll();
		const fresh = data.themes.find((t) => t.id === themeId);
		if (fresh && editingId === themeId) seed(fresh);
	}

	/** Load one theme's stored design into the editor's state. */
	function seed(theme: (typeof themes)[number]) {
		const order = themeSections(theme.config);
		// The theme's own sections first, then the layout's others unticked, so
		// a section left out once (or added to the app since, as Selected work
		// was) can be ticked back on. Saving stores only the ticked ones.
		const rest = defaultSections(themeLayout(theme.config)).filter((s) => !order.includes(s));
		orderDraft[theme.id] = [...order, ...rest];
		// A theme that names its sections has opted the rest out; one that names
		// none shows them all, which is what `themeSections` already returns.
		enabledDraft[theme.id] = new SvelteSet(theme.config.sections ?? order);
		accentDraft[theme.id] = theme.config.accent ?? DEFAULT_ACCENT;
		layoutDraft[theme.id] = themeLayout(theme.config);
	}

	const LAYOUT_LABELS: Record<PortfolioLayout, string> = {
		basic: 'Basic: one column of sections',
		showcase: 'Showcase: full-height header, About me, quotes band, career cards'
	};

	/**
	 * Switch the editor to another layout. A theme that never chose its
	 * sections follows the layout's default order, so the list re-seeds to the
	 * new one; a theme that chose keeps its choice.
	 */
	function changeLayout(theme: (typeof themes)[number], layout: PortfolioLayout) {
		layoutDraft[theme.id] = layout;
		if (!theme.config.sections) {
			const order = [...defaultSections(layout)];
			orderDraft[theme.id] = order;
			enabledDraft[theme.id] = new SvelteSet(order);
		}
	}

	function openEditor(theme: (typeof themes)[number]) {
		if (editingId === theme.id) {
			editingId = null;
			return;
		}
		editingId = theme.id;
		seed(theme);
	}

	function move(themeId: number, index: number, delta: number) {
		const order = [...(orderDraft[themeId] ?? [])];
		const target = index + delta;
		if (target < 0 || target >= order.length) return;
		[order[index], order[target]] = [order[target], order[index]];
		orderDraft[themeId] = order;
	}

	// SvelteSet is reactive in place, so this mutates rather than reassigning —
	// a plain Set inside $state tracks neither, which is why this used to have
	// to replace the whole object to repaint a single checkbox.
	function toggle(themeId: number, section: PortfolioSection) {
		const set = enabledDraft[themeId];
		if (!set) return;
		if (set.has(section)) set.delete(section);
		else set.add(section);
	}

	function fontOf(theme: (typeof themes)[number], which: 'heading' | 'body'): string {
		return theme.config.fonts?.[which] ?? '';
	}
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

	<!--
		The order Selected work opens with. Career order until it is dragged;
		the order lives on the entries (featured_sort), not in a theme, so every
		theme shows the same one. Only drawn once something is featured.
	-->
	{#if featuredOrder.items.length > 0}
		<Card class="mb-6">
			<div class="p-4">
				<h2 class="mb-1 flex items-center gap-2 font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon icon={faListOl} class="h-4 w-4" />
					Selected work order
				</h2>
				<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
					{featuredOrder.ordering === 'manual'
						? 'In the order you chose. Anything you feature later goes after these, in career order.'
						: 'In career order: newest role first, each with its projects, then side projects. Reorder to choose what opens the carousel.'}
				</p>
				<ReorderableList
					bind:reorderMode={reorderingFeatured}
					items={featuredOrder.items}
					ordering={featuredOrder.ordering}
					itemKey={(item) => item.key}
					type="featured-order"
					label="selected work"
					actions={{ reorder: 'reorderFeatured', reset: 'resetFeaturedOrder' }}
					resetLabel="Back to career order"
					resetTitle="Discard the order you chose and show Selected work in career order again"
				>
					{#snippet row(item)}
						{@render featuredRow(item)}
					{/snippet}
				</ReorderableList>
				{#if !reorderingFeatured}
					<ol class="mt-2 space-y-1.5">
						{#each featuredOrder.items as item, i (item.key)}
							<li class="flex items-center gap-3 text-sm">
								<span class="w-5 shrink-0 text-right text-xs text-[var(--dash-text-muted)]">
									{i + 1}.
								</span>
								{@render featuredRow(item)}
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		</Card>
	{/if}

	{#snippet featuredRow(item: (typeof featuredOrder.items)[number])}
		<FontAwesomeIcon
			icon={item.kind === 'side' ? faLightbulb : faBriefcase}
			class="h-3.5 w-3.5 shrink-0 text-[var(--dash-primary)]"
		/>
		<span class="min-w-0 truncate">
			<span class="font-medium text-[var(--dash-text)]">{item.title}</span>
			<span class="text-[var(--dash-text-muted)]">
				· {FEATURED_KIND_LABELS[item.kind]}{item.company ? ` at ${item.company}` : ''}
			</span>
		</span>
	{/snippet}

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
			<Card>
				<div class="flex items-start gap-4 p-4">
					{#if theme.config.thumbnail}
						<img
							src={assetUrl(theme.config.thumbnail)}
							alt=""
							class="h-16 w-16 rounded object-cover"
						/>
					{:else}
						<div
							class="flex h-16 w-16 items-center justify-center rounded"
							style:background={theme.config.accent ?? 'var(--dash-bg)'}
						>
							<FontAwesomeIcon icon={faPalette} class="h-6 w-6 text-white/80" />
						</div>
					{/if}

					<div class="min-w-0 flex-1">
						{#if renamingId === theme.id}
							<form
								method="POST"
								action="?/rename"
								use:enhance={() =>
									async ({ update }) => {
										await update();
										renamingId = null;
									}}
								class="flex gap-2"
							>
								<input type="hidden" name="themeId" value={theme.id} />
								<input
									name="name"
									bind:value={renameValue}
									required
									class="flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-[var(--dash-text)]"
								/>
								<button type="submit" class="text-sm text-[var(--dash-primary)]">Save</button>
								<button
									type="button"
									onclick={() => (renamingId = null)}
									class="text-sm text-[var(--dash-text-secondary)]"
								>
									Cancel
								</button>
							</form>
						{:else}
							<h3 class="truncate font-medium text-[var(--dash-text)]">{theme.name}</h3>
							<p class="text-sm text-[var(--dash-text-secondary)]">
								<code class="text-xs">{theme.slug}</code>
								· {themeSections(theme.config).length} sections
							</p>
						{/if}
					</div>

					<div class="flex shrink-0 gap-2">
						<button
							type="button"
							title="Rename"
							onclick={() => {
								renamingId = theme.id;
								renameValue = theme.name;
							}}
							class="p-2 text-[var(--dash-text-secondary)] hover:text-[var(--dash-primary)]"
						>
							<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
						</button>
						<button
							type="button"
							onclick={() => openEditor(theme)}
							class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)]"
						>
							{editingId === theme.id ? 'Close' : 'Design'}
						</button>
						<button
							type="button"
							title="Delete"
							onclick={() => (deleteId = theme.id)}
							class="p-2 text-[var(--dash-text-secondary)] hover:text-red-600"
						>
							<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
						</button>
					</div>
				</div>

				{#if editingId === theme.id}
					<div class="border-t border-[var(--dash-border)] p-4">
						<form
							method="POST"
							action="?/design"
							use:enhance={() => keepState(theme.id)}
							class="flex flex-col gap-5"
						>
							<input type="hidden" name="themeId" value={theme.id} />

							<label>
								<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Layout</span>
								<select
									name="layout"
									value={layoutDraft[theme.id]}
									onchange={(e) => changeLayout(theme, e.currentTarget.value as PortfolioLayout)}
									class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
								>
									{#each data.layouts as layout (layout)}
										<option value={layout}>{LAYOUT_LABELS[layout]}</option>
									{/each}
								</select>
							</label>

							<div class="grid gap-4 sm:grid-cols-3">
								<label>
									<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Accent</span>
									<input
										type="color"
										name="accent"
										bind:value={accentDraft[theme.id]}
										class="h-10 w-full rounded border border-[var(--dash-border)]"
									/>
								</label>
								<label>
									<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
										Heading font
									</span>
									<select
										name="headingFont"
										class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
									>
										<option value="">Default</option>
										{#each data.fonts as font (font)}
											<option value={font} selected={fontOf(theme, 'heading') === font}>
												{font}
											</option>
										{/each}
									</select>
								</label>
								<label>
									<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
										Body font
									</span>
									<select
										name="bodyFont"
										class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
									>
										<option value="">Default</option>
										{#each data.fonts as font (font)}
											<option value={font} selected={fontOf(theme, 'body') === font}>{font}</option>
										{/each}
									</select>
								</label>
							</div>

							<fieldset>
								<legend class="mb-2 text-sm font-medium text-[var(--dash-text)]">
									Colour scheme
								</legend>
								<div class="flex gap-4 text-sm text-[var(--dash-text-secondary)]">
									{#each [['', "Visitor's system setting"], ['light', 'Light'], ['dark', 'Dark']] as [value, label] (value)}
										<label class="flex items-center gap-2">
											<input
												type="radio"
												name="colorScheme"
												{value}
												checked={(theme.config.colorScheme ?? '') === value}
											/>
											{label}
										</label>
									{/each}
								</div>
							</fieldset>

							<fieldset>
								<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Sections</legend>
								<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
									A section with nothing in your profile to show is skipped when the site renders,
									whether or not it is ticked here.
								</p>
								<ul class="flex flex-col gap-1">
									{#each orderDraft[theme.id] ?? [] as section, i (section)}
										<li
											class="flex items-center gap-3 rounded border border-[var(--dash-border)] px-3 py-2"
										>
											<input type="hidden" name="order" value={section} />
											<input
												type="checkbox"
												name="sections"
												value={section}
												checked={enabledDraft[theme.id]?.has(section) ?? false}
												onchange={() => toggle(theme.id, section)}
											/>
											<span class="flex-1 text-sm text-[var(--dash-text)]">
												{SECTION_LABELS[section] ?? section}
											</span>
											{#if layoutDraft[theme.id] === 'showcase' && section !== 'header'}
												<input
													name="title.{section}"
													value={theme.config.titles?.[section] ?? ''}
													maxlength="80"
													placeholder="Heading"
													aria-label="Heading for {SECTION_LABELS[section] ?? section}"
													class="w-40 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-xs text-[var(--dash-text)]"
												/>
											{/if}
											<button
												type="button"
												title="Move up"
												disabled={i === 0}
												onclick={() => move(theme.id, i, -1)}
												class="p-1 text-[var(--dash-text-secondary)] disabled:opacity-30"
											>
												<FontAwesomeIcon icon={faArrowUp} class="h-3 w-3" />
											</button>
											<button
												type="button"
												title="Move down"
												disabled={i === (orderDraft[theme.id]?.length ?? 0) - 1}
												onclick={() => move(theme.id, i, 1)}
												class="p-1 text-[var(--dash-text-secondary)] disabled:opacity-30"
											>
												<FontAwesomeIcon icon={faArrowDown} class="h-3 w-3" />
											</button>
										</li>
									{/each}
								</ul>
							</fieldset>

							<fieldset>
								<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Career</legend>
								<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
									How much of your career the site prints in full. Projects you feature (the switch
									on a project's page) open it under Selected work, and then every other project is
									listed as one line, its write-up a click away.
								</p>
								<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
									<label>
										<span class="mb-1 block text-sm text-[var(--dash-text)]">Older roles</span>
										<select
											name="briefRolesAfterYears"
											value={String(careerDetail(theme.config).briefRolesAfterYears)}
											class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
										>
											{#each BRIEF_ROLES_AFTER_YEARS_OPTIONS as years (years)}
												<option value={String(years)}>
													{years === 'never'
														? 'Every role in full'
														: `One line each if they ended over ${years} years ago`}
												</option>
											{/each}
										</select>
									</label>
									<label>
										<span class="mb-1 block text-sm text-[var(--dash-text)]">
											Achievements per role
										</span>
										<select
											name="achievementsPerRole"
											value={String(careerDetail(theme.config).achievementsPerRole)}
											class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
										>
											{#each ACHIEVEMENTS_PER_ROLE_OPTIONS as count (count)}
												<option value={String(count)}>
													{count === 'all'
														? 'All of them'
														: `The first ${count}, the rest behind "Show more"`}
												</option>
											{/each}
										</select>
									</label>
								</div>
							</fieldset>

							<label class="block">
								<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
									Site address
								</span>
								<span class="mb-2 block text-xs text-[var(--dash-text-secondary)]">
									Where the site lives when it has a domain of its own. Search engines and link
									previews are pointed there. Leave it empty to use this app's address.
								</span>
								<input
									name="siteUrl"
									type="url"
									value={theme.config.siteUrl ?? ''}
									placeholder="https://"
									class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
								/>
							</label>

							{#if layoutDraft[theme.id] === 'showcase'}
								<input type="hidden" name="showcaseFields" value="1" />

								<fieldset class="text-sm text-[var(--dash-text-secondary)]">
									<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">
										Private CV page
									</legend>
									<label class="flex items-start gap-2">
										<input
											type="checkbox"
											name="privateCv"
											checked={!!theme.config.privateCv}
											class="mt-1"
										/>
										<span>
											<span class="text-[var(--dash-text)]">
												Keep the full CV on a private page
											</span>
											<span class="mt-0.5 block text-xs">
												The public page then shows your introduction, the quotes and Selected work,
												as a carousel. The rest of your career moves to a page search engines are
												told to skip and only your portfolio share links open. A link leaves a
												cookie, so whoever opened it finds the page again from a menu at the top.
											</span>
										</span>
									</label>
								</fieldset>

								<fieldset>
									<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Palette</legend>
									<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
										One colour per role, for each scheme. Buttons and highlighted text follow the
										accent until you set them here.
									</p>
									<div class="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1 text-sm">
										<span></span>
										<span class="text-xs text-[var(--dash-text-secondary)]">Light</span>
										<span class="text-xs text-[var(--dash-text-secondary)]">Dark</span>
										{#each PALETTE_ROLES as role (role)}
											<span class="text-[var(--dash-text)]">{PALETTE_ROLE_LABELS[role]}</span>
											{#each ['light', 'dark'] as const as scheme (scheme)}
												<input
													type="color"
													name="palette.{scheme}.{role}"
													value={resolvePalette(theme.config, scheme)[role]}
													aria-label="{PALETTE_ROLE_LABELS[role]}, {scheme}"
													class="h-8 w-14 rounded border border-[var(--dash-border)]"
												/>
											{/each}
										{/each}
									</div>
								</fieldset>

								<fieldset class="flex flex-col gap-2 text-sm text-[var(--dash-text-secondary)]">
									<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">
										Behaviour
									</legend>
									<label class="flex items-center gap-2">
										<input
											type="checkbox"
											name="schemeSwitcher"
											checked={!!theme.config.schemeSwitcher}
										/>
										Let visitors switch between light and dark
									</label>
									<label class="flex items-center gap-2">
										<input type="checkbox" name="animations" checked={!!theme.config.animations} />
										Fade sections in as visitors scroll
									</label>
									<label class="flex items-center gap-2">
										<input type="checkbox" name="logoTint" checked={!!theme.config.logoTint} />
										Paint the logo in the button colour (for a one-colour logo)
									</label>
									<label class="flex items-center gap-2">
										<input
											type="checkbox"
											name="plainQuotes"
											checked={!!theme.config.plainQuotes}
										/>
										Show the quotes on the page background, not a coloured band
									</label>
								</fieldset>

								<label>
									<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
										Beside the header
									</span>
									<select
										name="headerArt"
										value={theme.config.headerArt ?? ''}
										class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
									>
										<option value="">Nothing</option>
										<option value="trace">An agent's runs, as a trace</option>
										<option value="code">A code review</option>
									</select>
								</label>

								<label>
									<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
										Contact text
									</span>
									<span class="mb-1 block text-xs text-[var(--dash-text-secondary)]">
										Shown above your email and phone once a visitor opens "Get in touch". Those two
										stay off the page until a Cloudflare check has passed.
									</span>
									<textarea
										name="contactIntro"
										rows="2"
										maxlength="500"
										value={theme.config.contactIntro ?? ''}
										class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
									></textarea>
								</label>

								<div class="grid gap-4 sm:grid-cols-2">
									<label>
										<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
											Footer note
										</span>
										<span class="mb-1 block text-xs text-[var(--dash-text-secondary)]">
											Put [brackets] around the words the link goes on, or the whole note links.
										</span>
										<input
											name="footerNote"
											maxlength="200"
											value={theme.config.footerNote ?? ''}
											placeholder="e.g. Logo by [Vecteezy]"
											class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
										/>
									</label>
									<label>
										<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
											Footer note link
										</span>
										<input
											name="footerNoteUrl"
											type="url"
											value={theme.config.footerNoteUrl ?? ''}
											placeholder="https://"
											class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
										/>
									</label>
								</div>

								<label class="flex items-start gap-2 text-sm text-[var(--dash-text-secondary)]">
									<input
										type="checkbox"
										name="businessFooter"
										checked={!!theme.config.businessFooter}
										class="mt-1"
									/>
									<span>
										<span class="text-[var(--dash-text)]">
											Show your business details in the footer
										</span>
										<span class="mt-0.5 block text-xs">
											The company name, address, VAT ID and registration number from Profile →
											Business, in place of your name, title and location. They are public on this
											site once it is on.
										</span>
									</span>
								</label>

								<label class="flex items-start gap-2 text-sm text-[var(--dash-text-secondary)]">
									<input
										type="checkbox"
										name="businessCityOnly"
										checked={!!theme.config.businessCityOnly}
										class="mt-1"
									/>
									<span>
										<span class="text-[var(--dash-text)]">Show the city only</span>
										<span class="mt-0.5 block text-xs">
											Leaves the street and postal code out of the footer, so a home address stays
											off the site.
										</span>
									</span>
								</label>
							{/if}

							<div>
								<button
									type="submit"
									class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white hover:bg-[var(--dash-primary-hover)]"
								>
									Save design
								</button>
							</div>
						</form>

						<!--
							Images are their own forms rather than fields on the one above:
							each is a separate row in presentation_template_assets, and a
							multipart submit that also carried the design fields would make
							"change the logo" and "change the accent" one undoable act.
						-->
						<div class="mt-6 border-t border-[var(--dash-border)] pt-4">
							<h4 class="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--dash-text)]">
								<FontAwesomeIcon icon={faImage} class="h-4 w-4" />
								Images
							</h4>
							<div class="flex flex-col gap-3">
								{#each ASSET_SLOTS as slot (slot.key)}
									{@const current =
										slot.key === 'thumbnail'
											? theme.config.thumbnail
											: theme.config.assets?.[
													slot.key as 'logo' | 'hero' | 'ogImage' | 'favicon' | 'photo'
												]}
									<div class="flex items-center gap-3">
										{#if current}
											<img src={assetUrl(current)} alt="" class="h-10 w-10 rounded object-cover" />
										{:else}
											<div
												class="h-10 w-10 rounded border border-dashed border-[var(--dash-border)]"
											></div>
										{/if}
										<div class="min-w-0 flex-1">
											<p class="text-sm text-[var(--dash-text)]">{slot.label}</p>
											<p class="text-xs text-[var(--dash-text-secondary)]">{slot.hint}</p>
										</div>
										<button
											type="button"
											onclick={() => (pickerFor = { themeId: theme.id, slot: slot.key })}
											class="rounded-lg border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] hover:border-[var(--dash-primary)]"
										>
											Library
										</button>
										<form
											method="POST"
											action="?/uploadAsset"
											enctype="multipart/form-data"
											use:enhance={() => keepState(theme.id)}
											class="flex items-center gap-2"
										>
											<input type="hidden" name="themeId" value={theme.id} />
											<input type="hidden" name="slot" value={slot.key} />
											<input
												type="file"
												name="file"
												accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/tiff"
												onchange={(e) => e.currentTarget.form?.requestSubmit()}
												class="max-w-[12rem] text-xs text-[var(--dash-text-secondary)]"
											/>
										</form>
										{#if current}
											<form
												method="POST"
												action="?/removeAsset"
												use:enhance={() => keepState(theme.id)}
											>
												<input type="hidden" name="themeId" value={theme.id} />
												<input type="hidden" name="slot" value={slot.key} />
												<button
													type="submit"
													title="Remove"
													class="p-2 text-[var(--dash-text-secondary)] hover:text-red-600"
												>
													<FontAwesomeIcon icon={faXmark} class="h-4 w-4" />
												</button>
											</form>
										{/if}
									</div>
								{/each}
							</div>
						</div>
					</div>
				{/if}
			</Card>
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
		onpick={(itemId, crop) => pickAsset(target.themeId, target.slot, itemId, crop)}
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
