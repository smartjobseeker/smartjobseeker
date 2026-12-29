<script lang="ts">
	/**
	 * The third section: what is on the version built for this job, or what
	 * would be. The host page must expose what `TailoredActions`,
	 * `TailoredDetails`, `ItemPicker` and `AnonymousSwitch` ask for.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faLayerGroup } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import AnonymousCheck from './AnonymousCheck.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import ItemPicker from './ItemPicker.svelte';
	import TailoredActions from './TailoredActions.svelte';
	import TailoredDetails from './TailoredDetails.svelte';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import type { SendingDocument } from './types';

	let {
		choice,
		contentsView = $bindable(),
		app,
		versions,
		tailored,
		profileMovedOn,
		decisions,
		gaps,
		items,
		wordings,
		jobWords,
		lastRun,
		sending,
		anonymityHits
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'versions'
		| 'tailored'
		| 'profileMovedOn'
		| 'decisions'
		| 'gaps'
		| 'items'
		| 'wordings'
		| 'jobWords'
		| 'lastRun'
		| 'anonymityHits'
	> & {
		choice: DocumentChoice;
		/** Which view of the contents is showing; the card above decides when it changes by itself. */
		contentsView: 'everything' | 'changes';
		/** What is recorded as going out; null when nothing is. */
		sending: SendingDocument | null;
	} = $props();

	const { docType, docLabel, nameOf, recordedLabel, choseTailored, pickerBase } = $derived(choice);

	let itemTotal = $derived(items.reduce((n, group) => n + group.rows.length, 0));
	/** Counted against what actually prints: a row inside a hidden role does not. */
	let itemsShowing = $derived(
		items.reduce((n, group) => n + (group.on ? group.rows.filter((r) => r.on).length : 0), 0)
	);
	/**
	 * Decisions that change the document (see Decision.keptAsBase), and the
	 * words it carries of its own.
	 */
	let changeCount = $derived(decisions.filter((d) => !d.keptAsBase).length + jobWords.length);
	let tailoredBaseName = $derived(tailored?.baseSlug ? nameOf(tailored.baseSlug) : '');
</script>

<Card padding="lg">
	<div class="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
		<h3 class="flex items-center gap-2 text-sm font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon icon={faLayerGroup} class="h-3.5 w-3.5 text-[var(--dash-primary)]" />
			What's on it
		</h3>
		{#if tailored}
			<!-- Two answers about one document: what prints, and what was changed
		     against the version it builds on. They were two lists, one above
		     the other, and read as two things. -->
			<div
				role="tablist"
				aria-label="What to list"
				class="inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)] text-xs"
			>
				<button
					type="button"
					role="tab"
					aria-selected={contentsView === 'everything'}
					onclick={() => (contentsView = 'everything')}
					class="px-3 py-1.5 transition-colors {contentsView === 'everything'
						? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
						: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'}"
				>
					Everything <span class="text-[10px] opacity-80">{itemsShowing} of {itemTotal}</span>
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={contentsView === 'changes'}
					onclick={() => (contentsView = 'changes')}
					class="border-l border-[var(--dash-border)] px-3 py-1.5 transition-colors {contentsView ===
					'changes'
						? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
						: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'}"
				>
					Changes <span class="text-[10px] opacity-80">{changeCount}</span>
				</button>
			</div>
		{:else}
			<span class="text-xs text-[var(--dash-text-secondary)]">
				{itemsShowing} of {itemTotal} items print
			</span>
		{/if}
	</div>

	<!-- Which document the switches below edit, said before the first one.
     Everything else on this page is about the document being SENT; this
     section is about the tailored version whether or not it is sent. -->
	<p class="text-xs text-[var(--dash-text-secondary)]">
		{#if tailored}
			<span class="font-medium text-[var(--dash-text)]">{tailored.name}</span>, the {docLabel}
			tailored for this job{#if !choseTailored}, which you aren't sending right now{/if}. Changes
			here apply to this job only; your general versions and your profile stay as they are.
		{:else}
			<span class="font-medium text-[var(--dash-text)]">{recordedLabel}</span>. Changing anything
			here makes a version of it just for this job, and {recordedLabel} itself stays as it is.
		{/if}
	</p>

	{#if tailored}
		<TailoredActions
			{tailored}
			{versions}
			{docType}
			{changeCount}
			{profileMovedOn}
			template={app.cv_template_sent}
			locale={app.cv_locale_sent}
		/>
	{/if}

	<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
		{#if tailored && contentsView === 'changes'}
			<TailoredDetails
				{tailored}
				{decisions}
				words={jobWords}
				{gaps}
				{docType}
				baseName={tailoredBaseName}
				{lastRun}
			/>
		{:else if items.length > 0}
			<ItemPicker {items} {wordings} {docType} baseSlug={pickerBase} />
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
