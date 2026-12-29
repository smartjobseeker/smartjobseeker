<script lang="ts">
	/**
	 * The third section: what is on the version built for this job, or what
	 * would be. The host page must expose what `TailoredActions`,
	 * `ItemPicker` and `AnonymousSwitch` ask for.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faLayerGroup } from '@fortawesome/free-solid-svg-icons';
	import { hiddenSkillsKey } from '#lib/version-coverage.ts';
	import Card from '../../../components/Card.svelte';
	import AnonymousCheck from './AnonymousCheck.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import ItemPicker from './ItemPicker.svelte';
	import TailoredActions from './TailoredActions.svelte';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import type { SendingDocument } from './types';

	let {
		choice,
		app,
		tailored,
		profileMovedOn,
		items,
		wordings,
		coverage,
		creditedNotNamed,
		jobWords,
		lastRun,
		sending,
		anonymityHits
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'tailored'
		| 'profileMovedOn'
		| 'items'
		| 'wordings'
		| 'coverage'
		| 'creditedNotNamed'
		| 'jobWords'
		| 'lastRun'
		| 'anonymityHits'
	> & {
		choice: DocumentChoice;
		/** What is recorded as going out; null when nothing is. */
		sending: SendingDocument | null;
	} = $props();

	const { docType, docLabel, pickerBase } = $derived(choice);

	let itemTotal = $derived(items.reduce((n, group) => n + group.rows.length, 0));
	/** Counted against what actually prints: a row inside a hidden role does not. */
	let itemsShowing = $derived(
		items.reduce((n, group) => n + (group.on ? group.rows.filter((r) => r.on).length : 0), 0)
	);
	/**
	 * The job's words for skills they have under another name, that this document
	 * does not list yet. One already printed inside a longer name says so: a
	 * keyword search finds "API" in "API design", a reader may not.
	 */
	let suggestions = $derived.by(() => {
		const key = (name: string) => name.trim().toLowerCase();
		const added = new Set(jobWords.map((word) => key(word.name)));
		const slug = tailored?.slug ?? app.cv_version_sent ?? '';
		const carried = coverage[hiddenSkillsKey(docType, slug)]?.carried ?? {};
		return creditedNotNamed
			.filter((credit) => !added.has(key(credit.skill)))
			.map((credit) => ({ ...credit, carriedBy: carried[key(credit.skill)] ?? null }));
	});
</script>

<Card padding="lg">
	<div class="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
		<h3 class="flex items-center gap-2 text-sm font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faLayerGroup} class="h-3.5 w-3.5 text-[var(--dash-primary)]" />
			What's on it
		</h3>
		<span class="text-xs text-[var(--dash-text-secondary)]">
			{itemsShowing} of {itemTotal} items print
		</span>
	</div>

	<p class="text-xs text-[var(--dash-text-secondary)]">Changes here are for this job only.</p>

	{#if tailored}
		<TailoredActions
			{tailored}
			{docType}
			{profileMovedOn}
			{lastRun}
			template={app.cv_template_sent}
			locale={app.cv_locale_sent}
		/>
	{/if}

	<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
		{#if items.length > 0}
			<ItemPicker {items} {wordings} {suggestions} {docType} baseSlug={pickerBase} />
		{:else}
			<p class="text-xs text-[var(--dash-text-secondary)]">
				Nothing on this {docLabel} to list yet.
			</p>
		{/if}
	</div>

	<!-- Last, because few employers ask for it. -->
	<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
		<AnonymousSwitch anonymous={!!app.anonymous} />
		{#if app.anonymous && sending}
			<div id="anonymous-check" class="mt-2 scroll-mt-20 pl-6">
				<AnonymousCheck {sending} hits={anonymityHits} />
			</div>
		{/if}
	</div>
</Card>
