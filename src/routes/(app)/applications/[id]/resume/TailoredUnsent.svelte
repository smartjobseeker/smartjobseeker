<script lang="ts">
	/**
	 * The version built for this job, when the record names something
	 * else. The contents section edits THAT version whatever the record
	 * says, and without a word here a switch there reads as an edit to the
	 * document named above. It did, to the person who built it.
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

	const { docType, docLabel, recorded, recordedLabel, saving, handleCvSubmit } = $derived(choice);

	let tailoredHasPdf = $derived(
		!!tailored &&
			pdfKeys.includes(exportKey(docType, tailored.slug, app.cv_template_sent, app.cv_locale_sent))
	);
</script>

<div class="mt-3 rounded-lg border border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/5 p-3">
	<p class="text-xs text-[var(--dash-text)]">
		{#if recorded}
			You also have a {docLabel} tailored for this job,
			<strong class="font-medium">{tailored.name}</strong>, but you're sending {recordedLabel}.
			“What's on it” below edits the tailored one.
		{:else}
			You have a {docLabel} tailored for this job:
			<strong class="font-medium">{tailored.name}</strong>.
		{/if}
	</p>
	<div class="mt-2 flex flex-wrap items-center gap-3">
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
				class="inline-flex items-center gap-1.5 rounded border border-[var(--dash-primary)]/40 bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary)]/10 disabled:opacity-70"
			>
				<FontAwesomeIcon
					icon={saving ? faCircleNotch : faCheck}
					spin={saving}
					class="h-2.5 w-2.5"
				/>
				{recorded ? 'Send this one instead' : 'Send this one'}
			</button>
		</form>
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
	</div>
</div>
