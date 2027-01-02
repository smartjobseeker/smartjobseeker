<script lang="ts">
	/*
	 * Two shapes here, neither resolvable: goto(u.pathname + u.search) re-enters the
	 * current page with changed query, and profileDocUrl() builds a public /p/<slug>
	 * document URL behind a function call.
	 */
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { assetUrl, DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheckCircle,
		faCog,
		faFileAlt,
		faFilePdf,
		faGlobe,
		faCodeBranch,
		faSync
	} from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../components/SectionHeader.svelte';
	import EmptyState from '../components/EmptyState.svelte';
	import { profileDocUrl } from '#lib/utils/profile-doc-url.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let versions = $derived(data.versions);
	let publicResumeVersionId = $derived(data.publicResumeVersionId);
	let publicCvVersionId = $derived(data.publicCvVersionId);
	let baseResumeVersionId = $derived(data.baseResumeVersionId);
	let baseCvVersionId = $derived(data.baseCvVersionId);
	let selectedTemplate = $derived(data.selectedTemplate);
	// The built-in "Standard" template plus this profile's DB-backed templates.
	let templateTiles = $derived([
		{
			id: DEFAULT_TEMPLATE_ID,
			label: 'Standard',
			description: 'Clean single-column layout',
			thumb: null as string | null
		},
		...data.templates.map((t) => ({
			id: t.slug,
			label: t.name,
			description: '',
			thumb: assetUrl(t.config?.thumbnail)
		}))
	]);
	let templateLabel = $derived(templateTiles.find((t) => t.id === selectedTemplate)?.label ?? '');

	// Template is a page-level lens persisted in ?template=; changing it re-runs
	// the loader (per-template "has PDF" state) and re-lenses every doc link.
	function selectTemplate(id: string) {
		const u = new URL(page.url.href);
		if (id === DEFAULT_TEMPLATE_ID) u.searchParams.delete('template');
		else u.searchParams.set('template', id);
		clearGenerated();
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(u.pathname + u.search, { reset: false, refreshAll: true });
	}

	// Language is a second page-level lens (?lang=), only shown when the profile
	// has translations. Mirrors selectTemplate.
	let selectedLocale = $derived(data.selectedLocale);
	let availableLocales = $derived(data.availableLocales);
	let localeLabel = $derived(
		selectedLocale === 'en'
			? ''
			: ` · ${
					availableLocales.find((l) => l.code === selectedLocale)?.nativeLabel ?? selectedLocale
				}`
	);
	function selectLocale(code: string) {
		const u = new URL(page.url.href);
		if (code === 'en') u.searchParams.delete('lang');
		else u.searchParams.set('lang', code);
		clearGenerated();
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(u.pathname + u.search, { reset: false, refreshAll: true });
	}

	let showAddForm = $state(false);
	let showAddAdvanced = $state(false);
	// A version's slug, or COMPLETE for the complete profile's files. A slug
	// cannot be it: slugs keep only letters, digits and dashes.
	const COMPLETE = '#complete';
	// The files being made: the row, the template and language they are made in
	// (its lens), and how to name them while they run. One job at a time. A
	// template or language switch leaves it running for the old lens, so the
	// spinner shows only in that lens; elsewhere the buttons wait, and say why.
	let generating = $state<{ key: string; lens: string; label: string } | null>(null);
	let generatedSlug = $state<string | null>(null);

	// Form states for new entry
	let newName = $state('');
	let newSlug = $state('');
	let newSlugManual = $state(false);
	let newExtendsIds = $state<number[]>([]);

	function slugify(text: string): string {
		return text
			.toLowerCase()
			.trim()
			.replace(/[^\w\s-]/g, '')
			.replace(/[\s_]+/g, '-')
			.replace(/-+/g, '-')
			.replace(/^-+|-+$/g, '');
	}

	function handleNewNameInput() {
		if (!newSlugManual) {
			newSlug = slugify(newName);
		}
	}

	function handleNewSlugInput() {
		newSlugManual = true;
	}

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function resetAddForm() {
		showAddForm = false;
		showAddAdvanced = false;
		newName = '';
		newSlug = '';
		newSlugManual = false;
		newExtendsIds = [];
	}

	function handleAddSubmit() {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') {
				resetAddForm();
			}
		};
	}

	// "PDFs generated" is a confirmation, not a state: it shows for a few seconds
	// and then the button comes back, so a later profile edit or a template or
	// language switch never leaves it claiming PDFs that are not current. Whether
	// a PDF exists for the current lens is the loader's hasResumePdf/hasCvPdf.
	const GENERATED_NOTICE_MS = 4000;
	let generatedTimer: ReturnType<typeof setTimeout> | undefined;

	function clearGenerated() {
		clearTimeout(generatedTimer);
		generatedSlug = null;
	}

	// The complete profile has no template, so only its language is its lens.
	function lensOf(key: string): string {
		return key === COMPLETE ? selectedLocale : `${selectedTemplate}|${selectedLocale}`;
	}

	function handleGenerateSubmit(slug: string, label: string) {
		const lens = lensOf(slug);
		generating = { key: slug, lens, label };
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			// Reload so hasResumePdf/hasCvPdf turn the button into "Regenerate".
			await update();
			generating = null;
			// Switched template or language while it ran: the PDFs made are not
			// the ones on screen now.
			if (result.type !== 'success' || lens !== lensOf(slug)) return;
			clearGenerated();
			generatedSlug = slug;
			generatedTimer = setTimeout(clearGenerated, GENERATED_NOTICE_MS);
		};
	}

	// A click on a button that waits for another job gets an answer under it,
	// rather than a tooltip a phone never shows.
	let waitNoticeKey = $state<string | null>(null);
	let waitTimer: ReturnType<typeof setTimeout> | undefined;

	function showWaitNotice(key: string) {
		clearTimeout(waitTimer);
		waitNoticeKey = key;
		waitTimer = setTimeout(() => (waitNoticeKey = null), GENERATED_NOTICE_MS);
	}

	$effect(() => () => {
		clearTimeout(generatedTimer);
		clearTimeout(waitTimer);
	});

	function isPublicResume(versionId: number): boolean {
		return publicResumeVersionId === versionId;
	}

	function isPublicCv(versionId: number): boolean {
		return publicCvVersionId === versionId;
	}

	function getDisplayName(version: (typeof versions)[0]): string {
		return version.name || version.slug || 'Untitled Version';
	}

	// A version's document in the selected template and language.
	function docUrl(version: (typeof versions)[0], docType: 'resume' | 'cv', pdf = false): string {
		return profileDocUrl({
			profileSlug: data.selectedProfile?.slug ?? '',
			docType,
			versionSlug: version.slug ?? '',
			isPublicVersion: docType === 'resume' ? isPublicResume(version.id) : isPublicCv(version.id),
			pdf,
			template: selectedTemplate,
			locale: selectedLocale
		});
	}

	// The toolbar shows a lens only when there is a choice to make.
	let showLocales = $derived(availableLocales.length > 1);
	let showTemplates = $derived(data.templates.length > 0);
</script>

<svelte:head>
	<title>Resumes & CVs - Smart Job Seeker</title>
</svelte:head>

<!-- One snippet for a row's PDF button, shared by the versions and the
     complete profile: what it says depends only on what is stored. -->
{#snippet pdfButton(key: string, stored: boolean, outOfDate: boolean, what: string)}
	{#if generating?.key === key && generating.lens === lensOf(key)}
		<span class="pdf-btn pointer-events-none text-amber-600">
			<FontAwesomeIcon icon={faCog} class="h-3 w-3 animate-spin" />
			Generating…
		</span>
	{:else if generatedSlug === key}
		<span class="pdf-btn pointer-events-none text-green-600">
			<FontAwesomeIcon icon={faCheckCircle} class="h-3 w-3" />
			Done
		</span>
	{:else}
		<!-- Waiting for another job looks disabled but is not, so a click can
		     say why instead of doing nothing. -->
		{@const waiting = generating !== null}
		<button
			type="submit"
			aria-disabled={waiting || undefined}
			onclick={(e) => {
				if (!waiting) return;
				e.preventDefault();
				showWaitNotice(key);
			}}
			title={generating
				? `Still generating ${generating.label}. One at a time.`
				: outOfDate
					? `Your profile changed after these files were made. Regenerate ${what}.`
					: `${stored ? 'Regenerate' : 'Generate'} ${what}`}
			class="pdf-btn {waiting ? 'cursor-default opacity-50' : 'cursor-pointer'} {stored &&
			!outOfDate
				? `text-[var(--dash-text-secondary)] ${waiting ? '' : 'hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)]'}`
				: `border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 ${waiting ? '' : 'hover:bg-amber-500/20'}`}"
		>
			<FontAwesomeIcon icon={stored ? faSync : faFilePdf} class="h-3 w-3" />
			{#if outOfDate}Out of date{:else if stored}Regenerate{:else}Generate{/if}
		</button>
		{#if waiting && waitNoticeKey === key}
			<p role="status" class="mt-1 text-xs text-[var(--dash-text-muted)]">
				Wait for {generating?.label} to finish.
			</p>
		{/if}
	{/if}
{/snippet}

<div class="space-y-5">
	<SectionHeader
		title="Resumes & CVs"
		icon={faFileAlt}
		showAddButton={!showAddForm && versions.length > 0}
		addLabel="Add Version"
		onAdd={() => (showAddForm = true)}
	/>

	<p class="-mt-2 text-sm text-[var(--dash-text-secondary)]">
		A general version isn't tied to one job. It decides which parts of your profile print, and is
		not a separate copy.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'resumes-and-cvs' })}
			class="text-[var(--dash-primary)] hover:underline"
		>
			How versions work
		</a>.
	</p>

	<!-- The page's two lenses, template (?template=) and language (?lang=): they
	     re-lens every document link and PDF button below. Each shows only when
	     there is a choice. -->
	{#if versions.length > 0 && (showTemplates || showLocales)}
		<div
			class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-2.5"
		>
			{#if showTemplates}
				<div class="flex items-center gap-2.5">
					<span class="text-xs font-medium tracking-wide text-[var(--dash-text-muted)] uppercase">
						Template
					</span>
					<div class="segmented" role="group" aria-label="Template">
						{#each templateTiles as t (t.id)}
							{@const active = selectedTemplate === t.id}
							<button
								type="button"
								onclick={() => selectTemplate(t.id)}
								aria-pressed={active}
								title={t.description || undefined}
								class:active
							>
								{#if t.thumb}
									<img
										src={t.thumb}
										alt=""
										class="h-6 w-[18px] rounded-sm border border-[var(--dash-border)] bg-white object-cover object-top"
									/>
								{:else}
									<span
										class="flex h-6 w-[18px] items-center justify-center rounded-sm border border-[var(--dash-border)] bg-white"
									>
										<FontAwesomeIcon icon={faFileAlt} class="h-2.5 w-2.5 text-gray-400" />
									</span>
								{/if}
								{t.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if showLocales}
				<div class="flex items-center gap-2.5">
					<span class="text-xs font-medium tracking-wide text-[var(--dash-text-muted)] uppercase">
						Language
					</span>
					<div class="segmented" role="group" aria-label="Language">
						{#each availableLocales as l (l.code)}
							{@const active = selectedLocale === l.code}
							<button
								type="button"
								onclick={() => selectLocale(l.code)}
								aria-pressed={active}
								class:active
							>
								{l.nativeLabel}
							</button>
						{/each}
					</div>
					{#if selectedLocale !== 'en'}
						<span class="text-xs text-[var(--dash-text-muted)]">
							Untranslated fields fall back to English.
						</span>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	{#if form && 'pdfsNotMade' in form && form.pdfsNotMade}
		<div
			role="status"
			class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-[var(--dash-text)]"
		>
			The version is saved, but its PDFs weren't made. {form.pdfsNotMade}
		</div>
	{/if}

	<!-- Add Form -->
	{#if showAddForm}
		<form
			method="POST"
			action="?/create"
			use:enhance={handleAddSubmit}
			class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
		>
			<h3 class="mb-3 font-medium text-[var(--dash-text)]">Add New Version</h3>
			<div class="space-y-3">
				<div>
					<label for="new-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Name
					</label>
					<input
						type="text"
						id="new-name"
						name="name"
						bind:value={newName}
						oninput={handleNewNameInput}
						placeholder="e.g., Full Stack Developer Resume"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<!-- Hidden slug field (auto-generated from name) -->
				<input type="hidden" name="slug" value={newSlug} />

				<!-- Advanced toggle -->
				<button
					type="button"
					onclick={() => (showAddAdvanced = !showAddAdvanced)}
					class="text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
				>
					{showAddAdvanced ? 'Hide' : 'Show'} advanced options
				</button>

				{#if showAddAdvanced}
					<div class="space-y-4 border-t border-[var(--dash-border)] pt-4">
						<div>
							<label for="new-slug" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
								Slug
							</label>
							<input
								type="text"
								id="new-slug"
								bind:value={newSlug}
								oninput={handleNewSlugInput}
								placeholder="e.g., fullstack-developer"
								pattern="[a-z0-9][a-z0-9-]*[a-z0-9]"
								class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 font-mono text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							/>
							<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
								Auto-generated from name. Used in URLs and version tags.
							</p>
						</div>

						{#if versions.length > 0}
							<div>
								<p class="mb-2 block text-sm font-medium text-[var(--dash-text)]">Extends</p>
								<div class="flex flex-wrap gap-x-4 gap-y-2">
									{#each versions as v (v.id)}
										<label
											class="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--dash-text)]"
										>
											<input
												type="checkbox"
												name="extendsIds"
												value={v.id}
												checked={newExtendsIds.includes(v.id)}
												onchange={(e) => {
													if (e.currentTarget.checked) {
														newExtendsIds = [...newExtendsIds, v.id];
													} else {
														newExtendsIds = newExtendsIds.filter((id) => id !== v.id);
													}
												}}
												class="rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
											/>
											{v.name || v.slug || 'Untitled'}
										</label>
									{/each}
								</div>
								<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
									Inherit tags and toggles from other versions
								</p>
							</div>
						{/if}
					</div>
				{/if}
			</div>

			<div class="mt-4 flex justify-end gap-2">
				<button
					type="button"
					onclick={resetAddForm}
					class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					Add Version
				</button>
			</div>
		</form>
	{/if}

	<!-- Versions: one row each. The name opens the version's page; the row
	     itself is not a link, because it holds links and a form of its own. -->
	{#if versions.length === 0 && !showAddForm}
		<EmptyState
			icon={faFileAlt}
			title="No general versions yet"
			description="Make one for each kind of job you go for, like &quot;Backend Engineer&quot;. You can send it to any job, or tailor it to one."
			actionLabel="Add First Version"
			onAction={() => (showAddForm = true)}
		/>
	{:else if versions.length > 0}
		<div
			class="divide-y divide-[var(--dash-border)] overflow-hidden rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)]"
		>
			<div
				class="doc-row doc-row-head bg-[var(--dash-bg)] text-xs font-medium tracking-wide text-[var(--dash-text-muted)] uppercase"
			>
				<span>Version</span>
				<span>Resume</span>
				<span>CV</span>
				<span class="text-right">PDFs</span>
			</div>
			{#each versions as version (version.id)}
				<div class="doc-row">
					<div class="min-w-0">
						<div class="flex min-w-0 items-center gap-2">
							<a
								href={resolve('/(app)/profile/resume/[id]', { id: String(version.id) })}
								class="truncate text-sm font-medium text-[var(--dash-text)] hover:text-[var(--dash-primary)] hover:underline"
								title={getDisplayName(version)}
							>
								{getDisplayName(version)}
							</a>
							{#if isPublicResume(version.id)}
								<span class="public-badge" title="Shown as your public resume">
									<FontAwesomeIcon icon={faGlobe} class="h-2.5 w-2.5" />
									Resume
								</span>
							{/if}
							{#if isPublicCv(version.id)}
								<span class="public-badge" title="Shown as your public CV">
									<FontAwesomeIcon icon={faGlobe} class="h-2.5 w-2.5" />
									CV
								</span>
							{/if}
							{#if baseResumeVersionId === version.id || baseCvVersionId === version.id}
								{@const both = baseResumeVersionId === version.id && baseCvVersionId === version.id}
								<span
									class="public-badge"
									title="Tailored {both
										? 'resumes and CVs start'
										: baseResumeVersionId === version.id
											? 'resumes start'
											: 'CVs start'} from this version"
								>
									<FontAwesomeIcon icon={faCodeBranch} class="h-2.5 w-2.5" />
									Base
								</span>
							{/if}
						</div>
						{#if version.date_created}
							<div class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
								Created {formatDate(version.date_created)}
							</div>
						{/if}
					</div>

					{#if data.selectedProfile?.slug}
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						{#each ['resume', 'cv'] as const as docType (docType)}
							<div class="doc-links">
								<span class="w-14 text-xs text-[var(--dash-text-muted)] sm:hidden">
									{docType === 'resume' ? 'Resume' : 'CV'}
								</span>
								<a href={docUrl(version, docType)} target="_blank">HTML</a>
								<span class="text-[var(--dash-border)]">·</span>
								<a href={docUrl(version, docType, true)} target="_blank">PDF</a>
							</div>
						{/each}
						<!-- eslint-enable svelte/no-navigation-without-resolve -->

						<form
							method="POST"
							action="?/generateExports"
							use:enhance={() =>
								handleGenerateSubmit(
									version.slug ?? '',
									`“${getDisplayName(version)}” in ${templateLabel}${localeLabel}`
								)}
							class="sm:text-right"
						>
							<input type="hidden" name="slug" value={version.slug} />
							<input type="hidden" name="template" value={selectedTemplate} />
							<input type="hidden" name="locale" value={selectedLocale} />
							{@render pdfButton(
								version.slug ?? '',
								version.hasResumePdf && version.hasCvPdf,
								version.pdfsOutOfDate,
								`the ${templateLabel} resume and CV PDFs${localeLabel}`
							)}
						</form>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<!-- The complete profile: no version, every row (#lib/complete-profile.ts).
	     Its own block rather than a version's, because it is the one document no
	     version decides. Only its owner can open it. -->
	{#if data.selectedProfile?.slug}
		{@const lang = selectedLocale === 'en' ? '' : `?lang=${selectedLocale}`}
		{@const base = resolve('/p/[slug]/(document)/complete', { slug: data.selectedProfile.slug })}
		{@const { stored, outOfDate } = data.completeExports}
		<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)]">
			<div class="doc-row doc-row-complete">
				<div class="min-w-0">
					<div class="text-sm font-medium text-[var(--dash-text)]">
						Complete profile{localeLabel}
					</div>
					<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
						Every role, achievement, project and course in one document, with what you keep off your
						resumes and CVs after what you show. The skills you show have their level and years. For
						an agency that tailors your CV in its own template. Only you can open it.
					</p>
				</div>
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<div class="doc-links">
					<a href="{base}{lang}" target="_blank">HTML</a>
					{#if stored}
						<span class="text-[var(--dash-border)]">·</span>
						<a href="{base}.pdf{lang}" data-sveltekit-reload>PDF</a>
						<span class="text-[var(--dash-border)]">·</span>
						<a href="{base}.docx{lang}" data-sveltekit-reload>Word (editable)</a>
					{/if}
				</div>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				<form
					method="POST"
					action="?/generateComplete"
					use:enhance={() => handleGenerateSubmit(COMPLETE, `the complete profile${localeLabel}`)}
					class="sm:text-right"
				>
					<input type="hidden" name="locale" value={selectedLocale} />
					{@render pdfButton(COMPLETE, stored, outOfDate, `the PDF and Word files${localeLabel}`)}
				</form>
			</div>
		</div>
	{/if}
</div>

<style>
	/* A version row: name, resume links, CV links, PDF button. Stacks on mobile. */
	.doc-row {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		padding: 0.75rem 1rem;
	}
	/* Column labels; on mobile each cell labels itself instead. */
	.doc-row-head {
		display: none;
		padding-top: 0.5rem;
		padding-bottom: 0.5rem;
	}
	@media (min-width: 640px) {
		.doc-row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 7.5rem 7.5rem 9.5rem;
			align-items: center;
			gap: 1rem;
		}
		/* The complete profile has one links column, spanning resume and CV. */
		.doc-row-complete {
			grid-template-columns: minmax(0, 1fr) 16rem 9.5rem;
		}
	}

	.doc-links {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 0.875rem;
	}
	.doc-links a {
		color: var(--dash-primary);
	}
	.doc-links a:hover {
		text-decoration: underline;
	}

	.public-badge {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		gap: 0.25rem;
		border-radius: 9999px;
		background: var(--dash-info-light);
		color: var(--dash-info);
		padding: 0.0625rem 0.5rem;
		font-size: 0.6875rem;
		font-weight: 500;
	}

	.pdf-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		border: 1px solid var(--dash-border);
		border-radius: 0.375rem;
		padding: 0.25rem 0.625rem;
		font-size: 0.75rem;
		font-weight: 500;
		white-space: nowrap;
		transition:
			color 0.15s,
			background-color 0.15s,
			border-color 0.15s;
	}

	.segmented {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.125rem;
		border: 1px solid var(--dash-border);
		border-radius: 0.5rem;
		background: var(--dash-bg);
		padding: 0.125rem;
	}
	.segmented button {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		cursor: pointer;
		border-radius: 0.375rem;
		padding: 0.25rem 0.625rem;
		font-size: 0.875rem;
		color: var(--dash-text-secondary);
		transition:
			color 0.15s,
			background-color 0.15s;
	}
	.segmented button:hover {
		color: var(--dash-text);
	}
	.segmented button.active {
		background: var(--dash-card);
		color: var(--dash-text);
		font-weight: 500;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
	}
</style>
