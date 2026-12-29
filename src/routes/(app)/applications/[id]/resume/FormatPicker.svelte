<script lang="ts">
	/**
	 * How the version tailored for this job goes out: its template and language,
	 * beside the document type the card asks for above. Which version it is, is
	 * no question here, because a job with a version of its own uses that one.
	 * The host page must expose `setCvSent`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faSave } from '@fortawesome/free-solid-svg-icons';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import PresentationControls from './PresentationControls.svelte';

	let {
		app,
		choice,
		tailored,
		templates,
		availableLocales
	}: Pick<DocumentForJobData, 'app' | 'templates' | 'availableLocales'> & {
		choice: DocumentChoice;
		tailored: NonNullable<DocumentForJobData['tailored']>;
	} = $props();

	const { docType, recorded, saving, pickedHasPdf, handleCvSubmit, cancelPicking } =
		$derived(choice);

	/**
	 * It is one selection, made for the type it was tailored as: a CV's was never
	 * cut to a page, and a resume's was. Sending it as the other one is allowed,
	 * and regenerating is what makes it that document.
	 */
	let asOther = $derived(
		app.cv_version_sent === tailored.slug && !!app.cv_type_sent && app.cv_type_sent !== docType
	);
</script>

<form method="POST" action="?/setCvSent" use:enhance={handleCvSubmit}>
	<input type="hidden" name="cv_type_sent" value={docType} />
	<input type="hidden" name="version_slug" value={tailored.slug} />
	<PresentationControls {choice} {templates} {availableLocales} />
	{#if asOther}
		<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
			{docType === 'resume'
				? 'This was tailored as a CV, which has no page limit. Tailor it again below to fit it to a resume’s length.'
				: 'This was tailored as a resume, so lines were left out to fit the page. Tailor it again below to get them back on the CV.'}
		</p>
	{/if}
	<div class="flex gap-2">
		<button
			type="submit"
			disabled={saving}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
		>
			<FontAwesomeIcon icon={saving ? faCircleNotch : faSave} spin={saving} class="h-3.5 w-3.5" />
			{#if saving}
				{pickedHasPdf ? 'Saving…' : 'Making the PDF…'}
			{:else}
				Save{pickedHasPdf ? '' : ' & make the PDF'}
			{/if}
		</button>
		{#if recorded}
			<button
				type="button"
				onclick={cancelPicking}
				class="flex items-center justify-center rounded-lg px-3 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				Cancel
			</button>
		{/if}
	</div>
</form>
