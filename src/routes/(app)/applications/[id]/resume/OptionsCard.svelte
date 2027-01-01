<script lang="ts">
	/**
	 * What is rarely changed about the document: the form it goes out in, and
	 * what can be done with it as a whole. Behind the Options
	 * button, so that the page is about what is on it.
	 *
	 * The host page must expose `setCvSent`, `clearCvSent`, `generatePdfs`,
	 * `promoteTailored` and `discardTailored`.
	 */
	import { enhance, type ActionResult } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBoxArchive,
		faCircleNotch,
		faRotate,
		faTrash,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import { BASE_LOCALE } from '#lib/resume-translations.ts';
	import Card from '../../../components/Card.svelte';
	import { applyInPlace } from '../../../components/form-answer';
	import DocTypeSwitch from './DocTypeSwitch.svelte';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import VersionPicker from './VersionPicker.svelte';

	let {
		choice,
		app,
		versions,
		tailored,
		wordings,
		coverage,
		defaultBase,
		profileSlug,
		hasJob,
		templates,
		availableLocales
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'versions'
		| 'tailored'
		| 'wordings'
		| 'coverage'
		| 'defaultBase'
		| 'profileSlug'
		| 'hasJob'
		| 'templates'
		| 'availableLocales'
	> & { choice: DocumentChoice } = $props();

	const { recorded, recordedLabel, recordedHasPdf, makingPdf, handleClear, handleMakePdf } =
		$derived(choice);

	/**
	 * What was typed for this job only is in the language it was typed in, and is
	 * not translated. Said when a language is chosen that it isn't written in.
	 */
	const notWritten = $derived(
		choice.localeCode === (app.cv_locale_sent || BASE_LOCALE)
			? []
			: wordings
					.filter((w) =>
						w.options.some(
							(o) =>
								o.id === w.pickedId &&
								o.onlyHere &&
								!(o.languages ?? [BASE_LOCALE]).includes(choice.localeCode)
						)
					)
					.map((w) => (w.context ? `${w.label} (${w.context})` : w.label))
	);

	let working = $state(false);
	/**
	 * Both destroy something: the tailored version with every choice on it, which
	 * takes another model call to get back, or the record of what was sent.
	 */
	let confirming = $state<'delete' | 'clear' | null>(null);

	let problem = $state('');
	const say = (text: string) => (problem = text);
	function ask(about: typeof confirming) {
		confirming = about;
		say('');
	}

	/** Either one changes which version there is, so the options are done with. */
	function closing() {
		working = true;
		say('');
		return async ({ result }: { result: ActionResult }) => {
			say(await applyInPlace(result));
			working = false;
			if (problem) return;
			confirming = null;
			choice.cancelPicking();
		};
	}

	const action =
		'inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors disabled:opacity-70';
</script>

<Card padding="lg">
	<DocTypeSwitch {choice} />
	<VersionPicker
		onlyHow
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
	{#if notWritten.length > 0}
		<p role="status" class="mt-3 text-xs text-[var(--dash-warning)]">
			You wrote this for this job in another language, so it won't be translated: {notWritten.join(
				', '
			)}. After saving, write it again in the new one.
		</p>
	{/if}

	<div
		class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--dash-border)] pt-3"
	>
		{#if app.cv_version_sent && recordedHasPdf}
			<!-- Every change made here prints it again by itself. This is for what
			     changed elsewhere: a template edited, a translation corrected. -->
			<form method="POST" action="?/generatePdfs" use:enhance={() => handleMakePdf(say)}>
				<button
					type="submit"
					disabled={makingPdf}
					class="{action} hover:text-[var(--dash-primary)]"
				>
					<FontAwesomeIcon
						icon={makingPdf ? faCircleNotch : faRotate}
						spin={makingPdf}
						class="h-3 w-3"
					/>
					{makingPdf ? 'Regenerating…' : 'Regenerate the PDF'}
				</button>
			</form>
		{/if}
		{#if tailored}
			<form method="POST" action="?/promoteTailored" use:enhance={closing}>
				<input type="hidden" name="name" value={tailored.name} />
				<button
					type="submit"
					disabled={working}
					title="Save it under Resumes &amp; CVs, to send to other jobs too"
					class="{action} hover:text-[var(--dash-primary)]"
				>
					<FontAwesomeIcon icon={faBoxArchive} class="h-3 w-3" />
					Keep as a general version
				</button>
			</form>
			<button
				type="button"
				onclick={() => ask('delete')}
				disabled={working}
				class="{action} hover:text-[var(--dash-error)]"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete the tailored version
			</button>
		{:else if recorded}
			<button
				type="button"
				onclick={() => ask('clear')}
				title="Forget what was recorded here"
				class="{action} hover:text-[var(--dash-error)]"
			>
				<FontAwesomeIcon icon={faXmark} class="h-3 w-3" />
				Clear this record
			</button>
		{/if}
	</div>

	{#if confirming}
		{@const deleting = confirming === 'delete'}
		<div
			class="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--dash-error)]/30 bg-[var(--dash-error)]/5 p-3"
		>
			<p class="flex-1 text-xs text-[var(--dash-text)]">
				{deleting
					? 'Delete the tailored version, with your choices on it?'
					: `Forget that you're sending ${recordedLabel}?`}
			</p>
			<form
				method="POST"
				action={deleting ? '?/discardTailored' : '?/clearCvSent'}
				use:enhance={() => (deleting ? closing() : handleClear(say))}
			>
				<button
					type="submit"
					disabled={working}
					class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dash-error)] px-3 py-1.5 text-xs text-white hover:opacity-90 disabled:opacity-70"
				>
					{deleting ? 'Delete it' : 'Clear'}
				</button>
			</form>
			<button
				type="button"
				onclick={() => ask(null)}
				class="text-xs text-[var(--dash-text-secondary)] hover:underline"
			>
				Never mind
			</button>
		</div>
	{/if}
	{#if problem}
		<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">{problem}</p>
	{/if}
</Card>
