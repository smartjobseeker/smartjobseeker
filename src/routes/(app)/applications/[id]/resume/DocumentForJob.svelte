<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faFileAlt, faSliders } from '@fortawesome/free-solid-svg-icons';
	import { tailorBase } from './tailor-base.svelte.ts';
	import DocumentCard from './DocumentCard.svelte';
	import { documentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobProps } from './document-for-job';
	import OptionsCard from './OptionsCard.svelte';
	import StartCard from './StartCard.svelte';
	import { tailoringRun } from './tailoring-run.svelte.ts';

	/**
	 * The document going out for this job.
	 *
	 * Without one, the offer to tailor leads and the general versions are a click
	 * under it: a version built for this job beats one written for a class of
	 * jobs. With one, the page is that document and what is on it, and whatever
	 * is rarely changed, another version included, is behind Options
	 * (planning/TAILORED-VERSIONS.md D42, D43).
	 *
	 * The host page must expose `setCvSent`, `clearCvSent`, `tailorVersion`,
	 * `discardTailored`, `promoteTailored`, `setItemState`, `setWording`,
	 * `addSkillWord`, `removeSkillWord`, `setAnonymous` and `generatePdfs`.
	 */
	let {
		app,
		versions,
		tailored,
		document = null,
		profileMovedOn,
		items,
		contacts = [],
		wordings,
		coverage,
		creditedNotNamed,
		jobWords = [],
		outOfReach,
		defaultBase,
		profileSlug,
		hasJob,
		templates = [],
		availableLocales = [],
		pdfKeys = [],
		anonymousSlugs = [],
		anonymityHits = null,
		tailoringNow = null,
		lastRun = null,
		tailoringError = null,
		specWarning = null
	}: DocumentForJobProps = $props();

	const choice = documentChoice(() => ({
		app,
		versions,
		tailored,
		defaultBase,
		hasJob,
		pdfKeys,
		tailoringNow
	}));
	const run = tailoringRun(() => ({
		running: tailoringNow !== null,
		lastRun,
		error: tailoringError
	}));
	const base = tailorBase(() => ({ versions, defaultBase, outOfReach, coverage }), choice);

	/** A first run makes its version early on and records it last: until then it is not one to show. */
	const hasDocument = $derived(choice.recorded || (!!tailored && tailoringNow === null));
	/** A tailored version nothing records yet still has to be saved as the one going out. */
	const optionsOpen = $derived(hasDocument && (choice.picking || !choice.recorded));

	const sending = $derived(
		choice.recorded
			? {
					label: choice.recordedLabel,
					anonymous: !!app.cv_version_sent && anonymousSlugs.includes(app.cv_version_sent),
					fromLibrary: !!app.cv_version_sent && !choice.choseTailored
				}
			: null
	);
	/** Marked anonymous, and going out with their name. A home town alone is no verdict. */
	const stillNamed = $derived(
		!!app.anonymous &&
			!!sending &&
			(!sending.anonymous || (anonymityHits ?? []).some((hit) => hit.kind !== 'hometown'))
	);
</script>

<div>
	<div class="mb-3 flex items-center justify-between gap-3">
		<h2 class="flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faFileAlt} class="h-5 w-5 text-[var(--dash-primary)]" />
			Tailor your {choice.docLabel}
		</h2>
		{#if choice.recorded}
			<button
				type="button"
				aria-expanded={optionsOpen}
				onclick={() => {
					if (optionsOpen) choice.cancelPicking();
					else choice.picking = true;
				}}
				class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faSliders} class="h-3 w-3" />
				Options
			</button>
		{/if}
	</div>

	<div class="space-y-4">
		{#if !hasDocument}
			<StartCard
				{run}
				{choice}
				{base}
				{app}
				{versions}
				{tailored}
				{coverage}
				{defaultBase}
				{profileSlug}
				{hasJob}
				{templates}
				{availableLocales}
				{specWarning}
			/>
		{:else}
			{#if optionsOpen}
				<OptionsCard
					{choice}
					{app}
					{versions}
					{tailored}
					{wordings}
					{coverage}
					{defaultBase}
					{profileSlug}
					{hasJob}
					{templates}
					{availableLocales}
				/>
			{/if}
			<DocumentCard
				{run}
				{choice}
				{app}
				{versions}
				{defaultBase}
				{tailored}
				{document}
				{profileMovedOn}
				{items}
				{contacts}
				{wordings}
				{coverage}
				{creditedNotNamed}
				{jobWords}
				{sending}
				{stillNamed}
				{profileSlug}
				{hasJob}
				{templates}
				{availableLocales}
				{anonymityHits}
			/>
		{/if}
	</div>
</div>
