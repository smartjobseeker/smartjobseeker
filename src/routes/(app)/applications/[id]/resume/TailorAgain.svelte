<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faRotate } from '@fortawesome/free-solid-svg-icons';
	import type { DocType } from '#lib/utils/profile-doc-url.ts';
	import type { TailoringRun } from './tailoring-run.svelte.ts';

	/**
	 * Tailoring what is on the page: again, or for the first time from the
	 * general version that goes out now. What the last run fell short on is said
	 * beside it.
	 *
	 * A run takes up to a minute and often lands on the same choices, so it says
	 * that it is under way and what came of it: without either, a run that worked
	 * reads as a button that did nothing.
	 *
	 * Which version it is built on is not asked: every eligible item competes
	 * whatever the base, so for most jobs another one changes nothing.
	 *
	 * The host page must expose `tailorVersion`.
	 */
	let {
		run,
		baseSlug,
		again,
		docType,
		profileMovedOn = false,
		template = null,
		locale = null,
		beside
	}: {
		run: TailoringRun;
		baseSlug: string;
		/** Whether there is a tailored version already. */
		again: boolean;
		docType: DocType;
		/**
		 * Whether the profile changed since a run last decided this document.
		 *
		 * What was added already prints: the version is decisions over live data,
		 * not a snapshot. What is out of date is the deciding, and the page budget
		 * it was fitted to. The button that fixes it says so, as the one for a
		 * PDF does on Resumes & CVs, and names what it does: it chooses again,
		 * where "Regenerate the PDF" only prints the same choices.
		 */
		profileMovedOn?: boolean;
		/**
		 * The presentation this application records, in storage form (null is the
		 * built-in template / base English), carried back into a regeneration.
		 */
		template?: string | null;
		locale?: string | null;
		/** What stands next to the button. */
		beside?: Snippet;
	} = $props();

	const { working, last, status, failed, track } = $derived(run);
</script>

<div class="mt-3">
	{#if last?.ranker === 'lexical'}
		<!-- The embedding service being unreachable produced a visibly worse
		     document with nothing anywhere to say why. -->
		<p class="mb-2 text-xs text-amber-600">
			Tailoring didn't fully work this time, so this is rougher than usual. Tailor again to retry.
		</p>
	{/if}
	{#if last?.pages && last.targetPages !== null && last.pages > last.targetPages}
		<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
			This is {last.pages} pages. Fitting it on {last.targetPages} would have cut too much.
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		<form method="POST" action="?/tailorVersion" use:enhance={track} class="contents">
			<input type="hidden" name="doc_type" value={docType} />
			<!-- The presentation this application already records, carried back so
			     the run keeps it. `tailorVersion` reads both off the form and then
			     WRITES them to `cv_template_sent` / `cv_locale_sent`, so omitting
			     them was not a missing default — it reset the record to the plain
			     template in English on every regenerate, and rendered the PDF
			     there. The branded Dutch file the row above links stayed on disk,
			     untouched and now stale, which is exactly what "I pressed
			     Regenerate and nothing happened" looks like. Empty is the storage
			     form of both defaults, which is what the action expects. -->
			<input type="hidden" name="template" value={template ?? ''} />
			<input type="hidden" name="locale" value={locale ?? ''} />
			<input type="hidden" name="base_slug" value={baseSlug} />
			{#if profileMovedOn && !working}
				<span class="text-xs text-amber-700 dark:text-amber-400">Your profile changed</span>
			{/if}
			<button
				type="submit"
				disabled={working}
				title={again
					? 'Chooses what fits this job again and makes a new PDF. Your own choices stay as they are.'
					: 'Chooses what fits this job and makes a new PDF. Your general version stays as it is.'}
				class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors disabled:opacity-70 {profileMovedOn
					? 'border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-400'
					: 'border-[var(--dash-border)] text-[var(--dash-primary)] hover:border-[var(--dash-primary)]/60'}"
			>
				<FontAwesomeIcon icon={working ? faCircleNotch : faRotate} spin={working} class="h-3 w-3" />
				{#if working}
					Tailoring…
				{:else}
					{again ? 'Tailor again' : 'Tailor it for this job'}
				{/if}
			</button>
		</form>
		{@render beside?.()}
		<span role="status" class="text-xs text-[var(--dash-text-secondary)]">
			{status}
		</span>
	</div>
	{#if failed}
		<p role="alert" class="mt-2 text-xs text-[var(--dash-error)]">{failed}</p>
	{/if}
</div>
