<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faFileAlt } from '@fortawesome/free-solid-svg-icons';
	import { tailorBase } from './tailor-base.svelte.ts';
	import ContentsCard from './ContentsCard.svelte';
	import { documentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobProps } from './document-for-job';
	import SendingCard from './SendingCard.svelte';

	/**
	 * The document going out for this job — built for it, checked, and recorded.
	 *
	 * One card, because it is one question. It was two: a version picker that
	 * also nudged you to tailor, above a panel that generated a version the
	 * picker then made you select. The loop existed because tailoring did not
	 * record itself; it does now, so what sat below is no longer an alternative
	 * to the row above but that row's provenance.
	 *
	 * Tailoring leads and the library is a disclosure under it. That ordering is
	 * the claim: a version built for this job beats one written for a class of
	 * jobs, and the library is for the other case — sending something to a job
	 * that isn't in here. It also means an applicant with no versions at all,
	 * which is every new user, no longer meets an empty dropdown as the first
	 * thing on the page.
	 *
	 * Two sections, one question each: what is being sent, and what is on it.
	 * There was a third, between them, on how the document holds up against the
	 * job, and the contents had a second view listing what tailoring changed. Both
	 * went (2026-12-29, planning/TAILORED-VERSIONS.md D42): tailoring already acts
	 * on what the checks reported, and the list of what is on and off, with the
	 * reason on each row, is where anything gets changed.
	 *
	 * The host page must expose `setCvSent`, `clearCvSent`, `tailorVersion`,
	 * `discardTailored`, `promoteTailored`, `setItemState`, `setWording`,
	 * `addSkillWord`, `removeSkillWord` and `generatePdfs`.
	 */
	let {
		app,
		versions,
		tailored,
		profileMovedOn,
		items,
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
		lastRun = null,
		specWarning = null
	}: DocumentForJobProps = $props();

	const choice = documentChoice(() => ({ app, versions, tailored, defaultBase, hasJob, pdfKeys }));
	const base = tailorBase(() => ({ versions, defaultBase, outOfReach, coverage }), choice);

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
	<div class="mb-3 flex items-center gap-2">
		<FontAwesomeIcon icon={faFileAlt} class="h-5 w-5 text-[var(--dash-primary)]" />
		<h2 class="text-lg font-semibold text-[var(--dash-text)]">Document for this job</h2>
	</div>

	<div class="space-y-4">
		<SendingCard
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
			{stillNamed}
			{specWarning}
		/>

		{#if items.length > 0 || tailored}
			<ContentsCard
				{choice}
				{app}
				{tailored}
				{profileMovedOn}
				{items}
				{wordings}
				{coverage}
				{creditedNotNamed}
				{jobWords}
				{lastRun}
				{sending}
				{anonymityHits}
			/>
		{/if}
	</div>
</div>
