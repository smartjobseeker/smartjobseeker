<script lang="ts">
	/**
	 * The version built for this job, while it isn't the one recorded: the
	 * answer on offer when nothing is, and the alternative when something else
	 * is. The contents section edits THAT version either way, and says so.
	 *
	 * The host page must expose `setCvSent`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faExternalLinkAlt,
		faFilePdf
	} from '@fortawesome/free-solid-svg-icons';
	import { exportKey, profileDocUrl } from '#lib/utils/profile-doc-url.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';

	let {
		app,
		choice,
		tailored,
		profileSlug,
		pdfKeys
	}: Pick<DocumentForJobData, 'app' | 'profileSlug' | 'pdfKeys'> & {
		choice: DocumentChoice;
		tailored: NonNullable<DocumentForJobData['tailored']>;
	} = $props();

	const { docType, recorded, saving, handleCvSubmit } = $derived(choice);

	let tailoredHasPdf = $derived(
		!!tailored &&
			pdfKeys.includes(exportKey(docType, tailored.slug, app.cv_template_sent, app.cv_locale_sent))
	);
</script>

<!-- The same row a recorded document gets, so it reads as the document it is. -->
<div
	class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--dash-border)] p-3 {recorded
		? 'mt-3'
		: 'bg-[var(--dash-bg)]'}"
>
	<div class="min-w-0">
		<p class="truncate text-sm font-medium text-[var(--dash-text)]">
			{tailored.name}<span class="font-normal text-[var(--dash-text-secondary)]">
				· {docType === 'cv' ? 'CV' : 'Resume'} · tailored for this job
			</span>
		</p>
	</div>
	<div class="flex flex-wrap items-center gap-3">
		{#if profileSlug}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={profileDocUrl({
					profileSlug,
					docType,
					versionSlug: tailored.slug,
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
			{#if tailoredHasPdf}
				<a
					href={profileDocUrl({
						profileSlug,
						docType,
						versionSlug: tailored.slug,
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
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		<form method="POST" action="?/setCvSent" use:enhance={handleCvSubmit}>
			<input type="hidden" name="cv_type_sent" value={docType} />
			<input type="hidden" name="version_slug" value={tailored.slug} />
			<!-- `setCvSent` writes the template and language from what it is
		     given, so a form naming only the version would change the
		     version AND silently reset the presentation. -->
			<input type="hidden" name="template" value={app.cv_template_sent ?? ''} />
			<input type="hidden" name="locale" value={app.cv_locale_sent ?? ''} />
			<button
				type="submit"
				disabled={saving}
				class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-70 {recorded
					? 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]'
					: 'border-transparent bg-[var(--dash-primary)] text-white hover:bg-[var(--dash-primary-hover)]'}"
			>
				<FontAwesomeIcon
					icon={saving ? faCircleNotch : faCheck}
					spin={saving}
					class="h-2.5 w-2.5"
				/>
				{recorded ? 'Send this one instead' : 'Send this one'}
			</button>
		</form>
	</div>
</div>
