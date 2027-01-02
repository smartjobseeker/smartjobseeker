<script lang="ts">
	/**
	 * Which document goes out for this job, and the ways to look at it. The host
	 * page must expose `generatePdfs`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faExternalLinkAlt,
		faFilePdf
	} from '@fortawesome/free-solid-svg-icons';
	import { profileDocUrl, type DocType } from '#lib/utils/profile-doc-url.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';

	let {
		app,
		choice,
		tailored,
		profileSlug,
		templates,
		availableLocales
	}: Pick<
		DocumentForJobData,
		'app' | 'tailored' | 'profileSlug' | 'templates' | 'availableLocales'
	> & {
		choice: DocumentChoice;
	} = $props();

	const { recorded, recordedLabel, docLabel, recordedHasPdf, makingPdf, cvSaved, handleMakePdf } =
		$derived(choice);

	/** Why the PDF could not be made, until something else is saved. */
	let problem = $derived.by(() => {
		void app;
		return '';
	});

	/** A tailored version nothing records yet is still the one shown. */
	let onTailored = $derived(!!tailored && (choice.choseTailored || !recorded));
	let name = $derived(
		app.cv_version_sent ? recordedLabel : onTailored ? tailored?.name : `Your plain ${docLabel}`
	);
	/** What sets it apart, blank for the defaults. */
	let details = $derived(
		[
			app.cv_template_sent
				? (templates.find((t) => t.slug === app.cv_template_sent)?.name ?? app.cv_template_sent)
				: '',
			app.cv_locale_sent
				? (availableLocales.find((l) => l.code === app.cv_locale_sent)?.nativeLabel ??
					app.cv_locale_sent)
				: '',
			onTailored ? 'tailored for this job' : app.cv_version_sent ? 'general version' : ''
		]
			.filter(Boolean)
			.join(' · ')
	);

	const url = (pdf: boolean) =>
		profileDocUrl({
			profileSlug: profileSlug ?? '',
			docType: app.cv_type_sent as DocType,
			versionSlug: app.cv_version_sent ?? '',
			pdf,
			template: app.cv_template_sent,
			locale: app.cv_locale_sent
		});
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
	<h3 class="min-w-0 truncate text-sm font-semibold text-[var(--dash-text)]">
		{name}
		{#if details}
			<span class="font-normal text-[var(--dash-text-secondary)]">· {details}</span>
		{/if}
		{#if cvSaved}
			<span class="text-xs font-normal text-[var(--dash-success)]">
				<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
				Saved
			</span>
		{/if}
	</h3>
	{#if app.cv_version_sent && app.cv_type_sent && profileSlug}
		<div class="flex flex-wrap items-center gap-3">
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a href={url(false)} target="_blank" rel="noopener" class="dash-link-ext">
				<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
				Open
			</a>
			{#if recordedHasPdf}
				<a href={url(true)} target="_blank" rel="noopener" class="dash-link-ext">
					<FontAwesomeIcon icon={faFilePdf} class="h-3 w-3" />
					PDF
				</a>
			{:else}
				<!-- The PDF link would 404: nothing renders one on demand. -->
				<form
					method="POST"
					action="?/generatePdfs"
					use:enhance={() => handleMakePdf((text) => (problem = text))}
				>
					<button
						type="submit"
						disabled={makingPdf}
						class="dash-link-ext !bg-amber-500/10 !text-amber-600 hover:!bg-amber-500/20 disabled:opacity-70"
					>
						<FontAwesomeIcon
							icon={makingPdf ? faCircleNotch : faFilePdf}
							spin={makingPdf}
							class="h-3 w-3"
						/>
						{makingPdf ? 'Making the PDF…' : 'Make the PDF'}
					</button>
				</form>
			{/if}
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	{/if}
</div>
{#if problem}
	<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">{problem}</p>
{/if}
