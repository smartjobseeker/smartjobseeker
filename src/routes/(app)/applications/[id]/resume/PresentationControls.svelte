<script lang="ts">
	/**
	 * Template and language, wherever the document is being decided.
	 *
	 * Rendered inside whichever form is asking — the tailor run or the library
	 * picker — so the same click that records a version records what it looks like
	 * and what language it is in. Three selects and one Save, not a lens above a
	 * list: the library page's switchers browse a list of documents, this one
	 * describes the single document going to this job.
	 *
	 * Absent for a profile with no templates of its own and no translations, which
	 * is most of them; the server then records the built-in template and English
	 * without ever being asked.
	 */
	import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';

	let {
		choice,
		templates,
		availableLocales
	}: Pick<DocumentForJobData, 'templates' | 'availableLocales'> & {
		choice: DocumentChoice;
	} = $props();

	/** Nothing to ask a profile with one template and one language — most of them. */
	let offersTemplate = $derived(templates.length > 0);
	let offersLocale = $derived(availableLocales.length > 1);
	let offersPresentation = $derived(offersTemplate || offersLocale);
</script>

{#if offersPresentation}
	<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
		{#if offersTemplate}
			<label class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
				Template
				<select
					name="template"
					bind:value={choice.templateSlug}
					class="rounded-md border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				>
					<option value={DEFAULT_TEMPLATE_ID}>Standard</option>
					{#each templates as t (t.slug)}
						<option value={t.slug}>{t.name}</option>
					{/each}
				</select>
			</label>
		{/if}
		{#if offersLocale}
			<label class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
				Language
				<select
					name="locale"
					bind:value={choice.localeCode}
					class="rounded-md border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				>
					{#each availableLocales as l (l.code)}
						<option value={l.code}>{l.nativeLabel}</option>
					{/each}
				</select>
			</label>
		{/if}
	</div>
{/if}
