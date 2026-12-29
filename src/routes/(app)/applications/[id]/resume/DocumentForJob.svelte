<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faFileAlt } from '@fortawesome/free-solid-svg-icons';
	import { tailorBase } from './tailor-base.svelte.ts';
	import ChecksCard from './ChecksCard.svelte';
	import ContentsCard from './ContentsCard.svelte';
	import { documentChecks } from './document-checks.svelte.ts';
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
	 * Between the record and the tailoring sit three different ways a document
	 * can fail this job — a required skill it holds back, a skill the match
	 * credits you for without the word appearing anywhere, and relevant work it
	 * leaves out. They are separate strips because they are separate failures
	 * with separate fixes; collapsing them into one "gaps" list would lose which
	 * lever applies.
	 *
	 * Three sections, one question each: what is being sent, how it holds up
	 * against this job, and what is on the version built for it. They were one
	 * card, and nothing marked where one question ended and the next began, so a
	 * switch in the last read as an edit to the document named in the first. It
	 * is that only when the record names the tailored version, which is why the
	 * first section now says so whenever it doesn't.
	 *
	 * The host page must expose `setCvSent`, `clearCvSent`, `tailorVersion`,
	 * `includeInTailored`, `discardTailored`, `keepDecision`, `rejectDecision`,
	 * `promoteTailored`, `setItemState`, `addSkillWord`, `removeSkillWord` and
	 * `generatePdfs`.
	 */
	let {
		app,
		versions,
		tailored,
		profileMovedOn,
		decisions,
		gaps,
		items,
		wordings,
		coverage,
		creditedNotNamed,
		jobWords = [],
		skillGroups = [],
		exclusions,
		outOfReach,
		heldBackParents,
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

	const choice = documentChoice(
		() => ({ app, versions, tailored, defaultBase, hasJob, pdfKeys }),
		() => {
			checks.lifted = [];
		}
	);
	const base = tailorBase(() => ({ versions, defaultBase, outOfReach, coverage }), choice);
	const checks = documentChecks(
		() => ({
			app,
			tailored,
			coverage,
			exclusions,
			heldBackParents,
			creditedNotNamed,
			jobWords,
			items,
			skillGroups
		}),
		choice
	);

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

	/**
	 * Which view of the contents is showing. Everything by default, because that
	 * is where the switches are; a run that has just finished opens on what it
	 * changed, which is the part worth reading right then.
	 */
	let contentsView = $state<'everything' | 'changes'>('everything');
	$effect(() => {
		if (lastRun) contentsView = 'changes';
	});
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

		{#if hasJob}
			<ChecksCard {choice} {checks} {tailored} {creditedNotNamed} />
		{/if}

		{#if items.length > 0 || tailored}
			<ContentsCard
				{choice}
				bind:contentsView
				{app}
				{versions}
				{tailored}
				{profileMovedOn}
				{decisions}
				{gaps}
				{items}
				{wordings}
				{jobWords}
				{lastRun}
				{sending}
				{anonymityHits}
			/>
		{/if}
	</div>
</div>
