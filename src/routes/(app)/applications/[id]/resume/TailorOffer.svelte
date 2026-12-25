<script lang="ts">
	/**
	 * The offer to build a document for this job, and the way past it to one of
	 * the applicant's own versions. The host page must expose `tailorVersion`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
	import type { TailorBase } from './tailor-base.svelte.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import PresentationControls from './PresentationControls.svelte';

	let {
		choice,
		base,
		versions,
		templates,
		availableLocales,
		specWarning
	}: Pick<DocumentForJobData, 'versions' | 'templates' | 'availableLocales' | 'specWarning'> & {
		choice: DocumentChoice;
		base: TailorBase;
	} = $props();

	const { docType, docLabel, working, track } = $derived(choice);
	const { baseSlug, baseName, baseWhy, showBasePicker, reachLabel } = $derived(base);
</script>

<!-- The offer. One button, and the base stated under it rather than
     asked in front of it. -->
<form method="POST" action="?/tailorVersion" use:enhance={track}>
	<input type="hidden" name="doc_type" value={docType} />
	<input type="hidden" name="base_slug" value={baseSlug} />
	<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
		Build a {docLabel} for this job: it picks what to <em>show</em> from everything on your profile —
		which achievements, which side projects, and any skill this job requires that your document would
		otherwise hide. It never rewrites your words.
	</p>
	{#if specWarning}
		<!-- Before the button, not after the result: every pass below keys off
	     the job's required skills, and with none it quietly does less and
	     hands back a document that looks exactly like a good one. -->
		<p
			class="mb-3 rounded-lg border border-[var(--dash-warning-border,var(--dash-border))] bg-[var(--dash-warning-bg,var(--dash-bg-hover))] px-3 py-2 text-xs text-[var(--dash-text-secondary)]"
		>
			{specWarning.message}
		</p>
	{/if}
	<PresentationControls {choice} {templates} {availableLocales} />
	<button
		type="submit"
		disabled={working}
		class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
	>
		{#if working}
			<FontAwesomeIcon icon={faCircleNotch} spin class="h-3.5 w-3.5" />
			Working…
		{:else}
			<FontAwesomeIcon icon={faWandMagicSparkles} class="h-3.5 w-3.5" />
			Tailor a {docLabel} for this job
		{/if}
	</button>
	<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
		<!-- A fact and a link, not an explanation. Basing on the version you
	     already send is the obvious thing to do, and saying why the
	     obvious thing was done is noise in front of a button — the
	     sentence that lived here explained the base at length and was
	     read as "this decides the contents" twice by the person who
	     built it. `baseWhy` is set only when the ranking overrode that
	     default, which is the one time the choice is worth a word. -->
		Based on
		<strong class="font-medium">
			{baseName || `your plain ${docLabel}`}
		</strong>{#if baseWhy}
			— {baseWhy}{/if}.
		{#if versions.length > 0}
			<button
				type="button"
				onclick={() => (base.showBasePicker = !showBasePicker)}
				class="text-[var(--dash-primary)] hover:underline"
			>
				{showBasePicker ? 'Never mind' : 'Change'}
			</button>
		{/if}
	</p>
	{#if showBasePicker}
		<!-- A real choice, not a formality. A run can reach a bullet, a
	     held-back skill, and a role hidden only by a version tag — but
	     never a skill group it leaves out, nor a role kept off this
	     document on purpose. That is what the count beside each option
	     is: what this base puts past reach. -->
		<select
			value={baseSlug}
			onchange={(e) => (base.chosenBase = e.currentTarget.value)}
			aria-label="Version to start from"
			class="mt-2 rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
		>
			<option value="">Your plain {docLabel}{reachLabel('')}</option>
			{#each versions as v (v.slug)}
				<option value={v.slug}>{v.name}{reachLabel(v.slug)}</option>
			{/each}
		</select>
	{/if}
</form>

<!-- The other case, kept quiet: a job that isn't really in here, or one
     that doesn't need its own document. -->
<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
	<button
		type="button"
		onclick={() => (choice.picking = true)}
		class="text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
	>
		Or send one of my versions as it is →
	</button>
</div>
