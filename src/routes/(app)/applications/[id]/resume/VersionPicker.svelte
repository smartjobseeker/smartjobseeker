<script lang="ts">
	/**
	 * Which version goes to this job, and how it goes out: the one tailored for
	 * it, when there is one, or a general one. Under Options only how: which one
	 * is chosen on the page itself (UseGeneral). The host page must expose
	 * `setCvSent`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faEye, faSave } from '@fortawesome/free-solid-svg-icons';
	import { profileDocUrl } from '#lib/utils/profile-doc-url.ts';
	import { hiddenSkillsKey } from '#lib/version-coverage.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import PresentationControls from './PresentationControls.svelte';

	let {
		app,
		choice,
		versions,
		tailored,
		coverage,
		defaultBase,
		profileSlug,
		hasJob,
		templates,
		availableLocales,
		onlyHow = false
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
	> & { choice: DocumentChoice; onlyHow?: boolean } = $props();

	const {
		docType,
		docLabel,
		versionSlug,
		templateSlug,
		localeCode,
		recorded,
		picking,
		saving,
		pickedHasPdf,
		handleCvSubmit,
		cancelPicking
	} = $derived(choice);

	/**
	 * Whether "no version" names something sendable.
	 *
	 * For most profiles it does not. `/p/[slug]/resume` with no version renders
	 * the profile's PUBLIC version, PDF export is keyed by slug, and the card
	 * links nothing for it — so on a profile with a public version set, "your
	 * plain resume" is a label for a document that cannot be sent, sitting at the
	 * top of the list of ones that can.
	 *
	 * It stays offered where it is real: a profile with no public version for
	 * this document type. And it stays offered to anyone who already recorded it,
	 * because a picker that cannot show what the record says would rewrite that
	 * record on the next save.
	 */
	let plainIsSendable = $derived(!(defaultBase?.[docType] ?? ''));
	let plainWasRecorded = $derived(recorded && !app.cv_version_sent && app.cv_type_sent === docType);
	let offerPlain = $derived(plainIsSendable || plainWasRecorded);

	/**
	 * How much of what this job asks for a candidate would actually print,
	 * appended to its name in the picker.
	 *
	 * The measurement used to headline this card as a suggestion to send one
	 * version over another. It reads better as an annotation on the choice than
	 * as a recommendation competing with the tailor button — same number, no
	 * second opinion about what to do with it.
	 */
	function covLabel(slug: string): string {
		const entry = coverage[hiddenSkillsKey(docType, slug)];
		// Nothing to say for a profile that names none of the job's skills
		// anywhere: every version would read "names 0".
		if (!entry || entry.required === 0 || entry.owned + entry.shown.length === 0) return '';
		return ` · names ${entry.shown.length} of ${entry.required}`;
	}

	/**
	 * It is one selection, made for the type it was tailored as: a CV's was never
	 * cut to a page, and a resume's was. Sending it as the other one is allowed,
	 * and tailoring again is what makes it that document.
	 */
	let asOther = $derived(
		!!tailored &&
			versionSlug === tailored.slug &&
			app.cv_version_sent === tailored.slug &&
			!!app.cv_type_sent &&
			app.cv_type_sent !== docType
	);

	let problem = $state('');

	/**
	 * Where to look at a candidate document before committing to it.
	 *
	 * Null for the version-less selection on purpose: `profileDocUrl` with no
	 * version produces a URL with no `?version=`, which the public route
	 * resolves to the profile's PUBLIC version — so a "preview" there would show
	 * a different document than the one being considered, which is worse than
	 * offering nothing.
	 */
	function previewUrl(slug: string): string | null {
		if (!profileSlug || !slug) return null;
		return profileDocUrl({
			profileSlug,
			docType,
			versionSlug: slug,
			template: templateSlug,
			locale: localeCode
		});
	}
</script>

{#snippet general()}
	{#if offerPlain}
		<option value="">Your plain {docLabel} (no version){covLabel('')}</option>
	{/if}
	{#each versions as v (v.slug)}
		<option value={v.slug}>{v.name}{covLabel(v.slug)}</option>
	{/each}
{/snippet}

{#if !hasJob}
	<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
		Link a job to this application to tailor a {docLabel} for it. Until then, pick the general version
		you're sending.
	</p>
{/if}
<form
	method="POST"
	action="?/setCvSent"
	use:enhance={() => handleCvSubmit((text) => (problem = text))}
>
	<input type="hidden" name="cv_type_sent" value={docType} />
	<PresentationControls {choice} {templates} {availableLocales} />
	{#if asOther}
		<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
			{docType === 'resume'
				? 'This was tailored as a CV, which has no page limit. Tailor it again below to fit it to a resume’s length.'
				: 'This was tailored as a resume, so lines were left out to fit the page. Tailor it again below to get them back on the CV.'}
		</p>
	{/if}
	<div class="flex flex-col gap-2 sm:flex-row">
		{#if onlyHow}
			<input type="hidden" name="version_slug" value={versionSlug} />
		{:else}
			<select
				name="version_slug"
				bind:value={choice.versionSlug}
				aria-label="Version to send"
				class="flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			>
				{#if tailored}
					<option value={tailored.slug}>Tailored for this job{covLabel(tailored.slug)}</option>
					<optgroup label="General versions">
						{@render general()}
					</optgroup>
				{:else}
					{@render general()}
				{/if}
			</select>
		{/if}
		<!-- The label says when the save is also a render. Exports are
	     keyed by version, template and language together, so a
	     combination nobody has exported yet has no PDF — and the save
	     makes one rather than leaving a dead link behind. It takes
	     seconds, which is worth a word in front of the click. -->
		<button
			type="submit"
			disabled={saving}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
		>
			<FontAwesomeIcon icon={saving ? faCircleNotch : faSave} spin={saving} class="h-3.5 w-3.5" />
			{#if saving}
				{pickedHasPdf ? 'Saving…' : 'Making the PDF…'}
			{:else}
				{recorded ? 'Save' : 'Set'}{pickedHasPdf ? '' : ' & make the PDF'}
			{/if}
		</button>
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		{#if previewUrl(versionSlug)}
			<a
				href={previewUrl(versionSlug)}
				target="_blank"
				rel="noopener"
				class="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faEye} class="h-3.5 w-3.5" />
				Preview
			</a>
		{/if}
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{#if recorded || picking}
			<button
				type="button"
				onclick={cancelPicking}
				class="flex items-center justify-center rounded-lg px-3 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				Cancel
			</button>
		{/if}
	</div>
	{#if problem}
		<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">{problem}</p>
	{/if}
</form>
