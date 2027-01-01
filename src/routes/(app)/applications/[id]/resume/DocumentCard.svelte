<script lang="ts">
	/**
	 * The document going out for this job: what it is called, the ways to look at
	 * it, and what is on it.
	 *
	 * A general version sent while a tailored one is kept is only shown. What is
	 * changed here is for this job only, so it would change the tailored version,
	 * which is not the one on screen.
	 *
	 * The host page must expose `setCvSent`, and what the parts below ask for.
	 */
	import { enhance } from '$app/forms';
	import { hiddenSkillsKey } from '#lib/version-coverage.ts';
	import Card from '../../../components/Card.svelte';
	import AnonymousCheck from './AnonymousCheck.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import DocumentEditor from './DocumentEditor.svelte';
	import DocumentHeader from './DocumentHeader.svelte';
	import TailorAgain from './TailorAgain.svelte';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import type { TailoringRun } from './tailoring-run.svelte.ts';
	import type { SendingDocument } from './types';
	import UseGeneral from './UseGeneral.svelte';

	let {
		run,
		choice,
		app,
		versions,
		defaultBase,
		tailored,
		document,
		profileMovedOn,
		items,
		contacts,
		wordings,
		coverage,
		creditedNotNamed,
		jobWords,
		sending,
		stillNamed,
		profileSlug,
		hasJob,
		templates,
		availableLocales,
		anonymityHits
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'versions'
		| 'defaultBase'
		| 'tailored'
		| 'document'
		| 'profileMovedOn'
		| 'items'
		| 'contacts'
		| 'wordings'
		| 'coverage'
		| 'creditedNotNamed'
		| 'jobWords'
		| 'anonymityHits'
		| 'profileSlug'
		| 'hasJob'
		| 'templates'
		| 'availableLocales'
	> & {
		run: TailoringRun;
		choice: DocumentChoice;
		/** What is recorded as going out; null when nothing is. */
		sending: SendingDocument | null;
		/** Whether it goes out anonymously and names the applicant all the same. */
		stillNamed: boolean;
	} = $props();

	const { docType, docLabel, pickerBase, recorded, choseTailored, saving, handleCvSubmit } =
		$derived(choice);

	/** Why it did not go back to the tailored version, until something else is saved. */
	let problem = $derived.by(() => {
		void app;
		return '';
	});

	/** Recorded as sent, and deleted from Resumes & CVs since. */
	let versionGone = $derived(!!app.cv_version_sent && !choice.nameOf(app.cv_version_sent));

	/** Another version goes out while this job's own is kept. */
	let setAside = $derived(!!tailored && recorded && !choseTailored);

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

{#snippet switcher()}
	<UseGeneral
		{app}
		{choice}
		{versions}
		{defaultBase}
		current={recorded && !choseTailored ? (app.cv_version_sent ?? '') : null}
		disabled={run.working}
	/>
{/snippet}

<Card padding="lg">
	<DocumentHeader {app} {choice} {tailored} {profileSlug} {templates} {availableLocales} />
	{#if stillNamed}
		<!-- Only the bad news: it has to be seen before the document is sent, and
		     the check itself is at the end. -->
		<p class="mt-2 text-xs text-amber-600">
			This still names you. <a href="#anonymous-check" class="underline">See where</a>
		</p>
	{/if}

	{#if tailored && setAside}
		<div class="mt-3 flex flex-wrap items-center gap-2">
			<form
				method="POST"
				action="?/setCvSent"
				use:enhance={() => handleCvSubmit((text) => (problem = text))}
			>
				<input type="hidden" name="version_slug" value={tailored.slug} />
				<input type="hidden" name="cv_type_sent" value={app.cv_type_sent} />
				<input type="hidden" name="template" value={app.cv_template_sent ?? ''} />
				<input type="hidden" name="locale" value={app.cv_locale_sent ?? ''} />
				<button
					type="submit"
					disabled={saving}
					class="rounded-lg border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:border-[var(--dash-primary)]/60 disabled:opacity-70"
				>
					Back to the tailored {docLabel}
				</button>
			</form>
			{@render switcher()}
		</div>
		{#if problem}
			<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">{problem}</p>
		{/if}
	{:else if hasJob}
		<TailorAgain
			{run}
			baseSlug={pickerBase}
			again={!!tailored}
			{docType}
			profileMovedOn={!!tailored && profileMovedOn}
			template={app.cv_template_sent}
			locale={app.cv_locale_sent}
			beside={switcher}
		/>
	{:else}
		<div class="mt-3">{@render switcher()}</div>
	{/if}

	{#if document}
		<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
			{#if setAside}
				<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
					To change things for this job, go back to the tailored {docLabel}.
				</p>
			{/if}
			<DocumentEditor
				{document}
				items={setAside ? [] : items}
				contacts={setAside ? [] : contacts}
				{wordings}
				suggestions={setAside ? [] : suggestions}
				docType={document.type === 'cv' ? 'cv' : 'resume'}
				baseSlug={pickerBase}
			/>
		</div>
	{:else if versionGone}
		<p class="mt-4 text-xs text-[var(--dash-text-secondary)]">
			You sent this version, but it was deleted since, so it can't be shown.
		</p>
	{/if}

	<!-- Last, because few employers ask for it. -->
	<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
		<AnonymousSwitch anonymous={!!app.anonymous} reprints={!!tailored} />
		{#if app.anonymous && sending}
			<div id="anonymous-check" class="mt-2 scroll-mt-20 pl-6">
				<AnonymousCheck {sending} hits={anonymityHits} />
			</div>
		{/if}
	</div>
</Card>
