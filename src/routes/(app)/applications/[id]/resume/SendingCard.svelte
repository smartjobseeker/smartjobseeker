<script lang="ts">
	/**
	 * The first section: what is being sent. The record when there is one, and
	 * otherwise the version tailored for this job, or the offer to make one, with
	 * the version picker a click away. The host page must
	 * expose `clearCvSent`, and what the parts below ask for.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPaperPlane, faXmark } from '@fortawesome/free-solid-svg-icons';
	import type { DocType } from '#lib/utils/profile-doc-url.ts';
	import Card from '../../../components/Card.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import type { TailorBase } from './tailor-base.svelte.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import RecordedDocument from './RecordedDocument.svelte';
	import SectionHeading from './SectionHeading.svelte';
	import TailoredUnsent from './TailoredUnsent.svelte';
	import TailorOffer from './TailorOffer.svelte';
	import VersionPicker from './VersionPicker.svelte';

	let {
		choice,
		base,
		app,
		versions,
		tailored,
		coverage,
		defaultBase,
		profileSlug,
		hasJob,
		templates,
		availableLocales,
		pdfKeys,
		anonymousSlugs,
		anonymityHits,
		specWarning
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'versions'
		| 'tailored'
		| 'coverage'
		| 'defaultBase'
		| 'profileSlug'
		| 'hasJob'
		| 'templates'
		| 'availableLocales'
		| 'pdfKeys'
		| 'anonymousSlugs'
		| 'anonymityHits'
		| 'specWarning'
	> & { choice: DocumentChoice; base: TailorBase } = $props();

	const { docType, recorded, recordedLabel, choseTailored, picking, pickerOpen, handleClear } =
		$derived(choice);

	const DOC_TYPES: { value: DocType; label: string }[] = [
		{ value: 'resume', label: 'Resume' },
		{ value: 'cv', label: 'CV' }
	];

	/**
	 * Clearing is a small destructive act on a factual record — what you told
	 * this application you sent — and the two other places on this page that
	 * throw something away (a note, a tailored version) both ask twice.
	 */
	let confirmingClear = $state(false);
</script>

<Card padding="lg">
	<SectionHeading icon={faPaperPlane} title="Sending" />
	{#if recorded && !picking}
		<RecordedDocument {app} {choice} {profileSlug} {templates} {availableLocales} />
	{:else}
		<!-- Nothing chosen yet, or the applicant asked to change it. The document
	     type governs everything below: what gets tailored, what the warnings
	     answer about, and what the links open. -->
		<div class="mb-4 inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)]">
			{#each DOC_TYPES as opt, i (opt.value)}
				<button
					type="button"
					onclick={() => {
						choice.docType = opt.value;
						choice.touched = true;
					}}
					class="px-3 py-1.5 text-sm transition-colors {docType === opt.value
						? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
						: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'} {i > 0
						? 'border-l border-[var(--dash-border)]'
						: ''}"
				>
					{opt.label}
				</button>
			{/each}
		</div>

		{#if pickerOpen}
			<VersionPicker
				{app}
				{choice}
				{versions}
				{tailored}
				{coverage}
				{defaultBase}
				{profileSlug}
				{hasJob}
				{templates}
				{availableLocales}
			/>
		{:else}
			{#if tailored}
				<TailoredUnsent {app} {choice} {tailored} {profileSlug} {pdfKeys} />
			{:else}
				<TailorOffer {choice} {base} {versions} {templates} {availableLocales} {specWarning} />
			{/if}
			<!-- The other case, kept quiet: a job that isn't really in here, or
			     one that doesn't need its own document. -->
			<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
				<button
					type="button"
					onclick={() => (choice.picking = true)}
					class="text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
				>
					Use a general version
				</button>
			</div>
		{/if}
	{/if}

	{#if recorded && tailored && !choseTailored && !picking}
		<TailoredUnsent {app} {choice} {tailored} {profileSlug} {pdfKeys} />
	{/if}

	<!-- Not with a version tailored for this job: that is the one in use unless
	     another is, so there is no "nothing" to go back to. Change picks another,
	     and deleting it clears the record with it. -->
	{#if recorded && !tailored}
		<div class="mt-4">
			{#if confirmingClear}
				<div class="inline-flex flex-wrap items-center gap-2">
					<span class="text-[10px] text-[var(--dash-text-secondary)]">
						Forget that you're sending {recordedLabel}?
					</span>
					<form
						method="POST"
						action="?/clearCvSent"
						use:enhance={() => {
							const done = handleClear();
							confirmingClear = false;
							return done;
						}}
					>
						<button type="submit" class="text-[10px] text-[var(--dash-error)] hover:underline">
							Clear
						</button>
					</form>
					<button
						type="button"
						onclick={() => (confirmingClear = false)}
						class="text-[10px] text-[var(--dash-text-secondary)] hover:underline"
					>
						Cancel
					</button>
				</div>
			{:else}
				<button
					type="button"
					onclick={() => (confirmingClear = true)}
					title="Forget what was recorded here"
					class="inline-flex items-center gap-1.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)]"
				>
					<FontAwesomeIcon icon={faXmark} class="h-2.5 w-2.5" />
					Clear this record
				</button>
			{/if}
		</div>
	{/if}
	<!-- Beside what is being sent, because it is a fact about who reads it:
	     the employer's procedure, true whichever document goes. -->
	<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
		<AnonymousSwitch
			anonymous={!!app.anonymous}
			sending={recorded
				? {
						label: recordedLabel,
						anonymous: !!app.cv_version_sent && anonymousSlugs.includes(app.cv_version_sent),
						fromLibrary: !!app.cv_version_sent && !choseTailored
					}
				: null}
			hits={anonymityHits}
		/>
	</div>
</Card>
