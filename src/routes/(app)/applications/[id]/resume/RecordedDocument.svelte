<script lang="ts">
	/**
	 * The document on record for this job, with what can be done with it. The
	 * host page must expose `generatePdfs`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faExternalLinkAlt,
		faFilePdf,
		faPen,
		faRotate
	} from '@fortawesome/free-solid-svg-icons';
	import { profileDocUrl, type DocType } from '#lib/utils/profile-doc-url.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';

	let {
		app,
		choice,
		profileSlug,
		templates,
		availableLocales
	}: Pick<DocumentForJobData, 'app' | 'profileSlug' | 'templates' | 'availableLocales'> & {
		choice: DocumentChoice;
	} = $props();

	const { recordedLabel, hasTailored, choseTailored, recordedHasPdf, makingPdf, cvSaved } =
		$derived(choice);

	/** What the record says it went out as, named — blank for the defaults. */
	let sentTemplateName = $derived(
		app.cv_template_sent
			? (templates.find((t) => t.slug === app.cv_template_sent)?.name ?? app.cv_template_sent)
			: ''
	);
	let sentLocaleName = $derived(
		app.cv_locale_sent
			? (availableLocales.find((l) => l.code === app.cv_locale_sent)?.nativeLabel ??
					app.cv_locale_sent)
			: ''
	);

	/**
	 * Named for what the click does, which is not the same thing twice: with no
	 * file it makes the first one, with a file it replaces it. Said in the label
	 * because the button looks identical either way and the difference is whether
	 * something already on disk is about to be overwritten.
	 */
	let pdfButtonLabel = $derived(
		makingPdf
			? recordedHasPdf
				? 'Regenerating…'
				: 'Making the PDF…'
			: recordedHasPdf
				? 'Regenerate the PDF'
				: 'Make the PDF'
	);
</script>

<!-- The answer, not the question. Open and PDF live here rather than in a
     footer below the checks: they act on this document, and putting them
     beside its name is what makes the row read as a record. -->
<div
	class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3"
>
	<div class="min-w-0">
		<p class="truncate text-sm font-medium text-[var(--dash-text)]">
			{recordedLabel}<span class="font-normal text-[var(--dash-text-secondary)]">
				· {app.cv_type_sent === 'cv' ? 'CV' : 'Resume'}{sentTemplateName
					? ` · ${sentTemplateName}`
					: ''}{sentLocaleName ? ` · ${sentLocaleName}` : ''}{choseTailored
					? ' · tailored for this job'
					: ''}
			</span>
		</p>
	</div>
	<div class="flex flex-wrap items-center gap-3">
		{#if app.cv_version_sent && app.cv_type_sent && profileSlug}
			{@const dt = app.cv_type_sent as DocType}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={profileDocUrl({
					profileSlug,
					docType: dt,
					versionSlug: app.cv_version_sent,
					template: app.cv_template_sent,
					locale: app.cv_locale_sent
				})}
				target="_blank"
				rel="noopener"
				class="dash-link-ext"
			>
				<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
				Open
			</a>
			{#if recordedHasPdf}
				<a
					href={profileDocUrl({
						profileSlug,
						docType: dt,
						versionSlug: app.cv_version_sent,
						pdf: true,
						template: app.cv_template_sent,
						locale: app.cv_locale_sent
					})}
					target="_blank"
					rel="noopener"
					class="dash-link-ext"
				>
					<FontAwesomeIcon icon={faFilePdf} class="h-3 w-3" />
					PDF
				</a>
			{/if}
			<!-- Offered whether or not a file already exists, because the two
		     cases the applicant reaches for it in are the same act. With no
		     stored export the PDF link would 404 and this is the way to one;
		     with a stale one — a template edited, a translation corrected,
		     bullets refitted — it is the way to a current one. Nothing else
		     on this page re-renders in place: every other refresh rides an
		     edit to the tailored version, the library's own Regenerate button
		     never lists `app-<id>` versions, and re-saving the same
		     template and language is a no-op by design. Hiding it once a file
		     existed left no way at all. -->
			<form
				method="POST"
				action="?/generatePdfs"
				use:enhance={() => {
					choice.makingPdf = true;
					return async ({ update }) => {
						await update();
						choice.makingPdf = false;
					};
				}}
			>
				<button
					type="submit"
					disabled={makingPdf}
					class="dash-link-ext disabled:opacity-70 {recordedHasPdf
						? 'border border-[var(--dash-border)] !bg-[var(--dash-bg)] !text-[var(--dash-text-secondary)] hover:!bg-[var(--dash-primary)]/10 hover:!text-[var(--dash-primary)]'
						: '!bg-amber-500/10 !text-amber-600 hover:!bg-amber-500/20'}"
				>
					<FontAwesomeIcon
						icon={makingPdf ? faCircleNotch : recordedHasPdf ? faRotate : faFilePdf}
						spin={makingPdf}
						class="h-3 w-3"
					/>
					{pdfButtonLabel}
				</button>
			</form>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		<!-- With a tailored version only its format is left to choose. A record that
		     names another one from before then stays what it says. -->
		{#if choseTailored || !hasTailored}
			<button
				type="button"
				onclick={() => {
					choice.picking = true;
					choice.touched = false;
				}}
				class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faPen} class="h-3 w-3" />
				{hasTailored ? 'Format' : 'Change'}
			</button>
		{/if}
	</div>
</div>
{#if cvSaved}
	<p class="mt-2 flex items-center gap-1.5 text-[10px] text-[var(--dash-success)]">
		<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
		Saved
	</p>
{/if}
