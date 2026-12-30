<script lang="ts">
	/*
	 * An export of ours, ZIP or JSON alike: what is in it, and where it goes. A
	 * new profile and a replace are written by the server from the whole file.
	 * Adding to a profile goes through the review a CV gets, which covers the CV
	 * content only: pictures, documents and applications can't be merged.
	 */
	import { enhance } from '$app/forms';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ResumeData } from '#lib/server/resume/types.ts';
	import { convertExportToResumeData } from '#lib/resume/convert-export.ts';
	import ArchiveJobs from './ArchiveJobs.svelte';
	import type { ExportFile } from './import-file';

	interface Props {
		file: File;
		contents: ExportFile;
		/** Null for an account with no profile yet: the file can only become one then. */
		profileName: string | null;
		onParsed: (data: ResumeData) => void;
		onError: (error: string | null) => void;
	}

	let { file, contents, profileName, onParsed, onError }: Props = $props();

	let target = $state<'new' | 'add' | 'overwrite'>('new');
	let submitting = $state(false);

	const choices = $derived([
		{
			value: 'new' as const,
			label: 'As a new profile',
			hint: 'Your current profile stays as it is'
		},
		{
			value: 'add' as const,
			label: `Add to ${profileName}`,
			hint: 'You pick the changes next. CV content only'
		},
		// A JSON has no pictures or documents, so replacing with one would lose them.
		...(contents.isArchive
			? [
					{
						value: 'overwrite' as const,
						label: `Replace ${profileName}`,
						hint: "Deletes what's in it now"
					}
				]
			: [])
	]);

	function review() {
		try {
			onParsed(convertExportToResumeData(contents.data));
		} catch {
			onError("We couldn't read the profile in this file.");
		}
	}
</script>

<form
	method="POST"
	action="?/import"
	enctype="multipart/form-data"
	use:enhance={({ formData, cancel }) => {
		if (target === 'add') {
			cancel();
			review();
			return;
		}
		formData.set('file', file);
		formData.set('importMode', target);
		submitting = true;
		onError(null);
		return async ({ result, update }) => {
			// The error page would lose the chosen file.
			if (result.type === 'error') onError("The import didn't work. Try again in a minute.");
			else await update({ reset: false });
			submitting = false;
		};
	}}
	class="space-y-4"
>
	<div>
		<h3 class="text-sm font-semibold text-[var(--dash-text)] sm:text-base">{contents.name}</h3>
		{#if contents.title}
			<p class="text-xs text-[var(--dash-text-secondary)] sm:text-sm">{contents.title}</p>
		{/if}
		{#if contents.counts.length > 0}
			<div class="mt-2 flex flex-wrap gap-1.5 sm:gap-2">
				{#each contents.counts as { label, count } (label)}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-0.5 text-xs font-medium text-[var(--dash-text-secondary)]"
					>
						{label}
						<span class="font-semibold text-[var(--dash-primary)]">{count}</span>
					</span>
				{/each}
			</div>
		{/if}
	</div>

	{#if profileName !== null}
		<div role="radiogroup" aria-label="Where to import it" class="grid gap-2 sm:grid-cols-3">
			{#each choices as choice (choice.value)}
				<label
					class="flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors {target ===
					choice.value
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
						: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
				>
					<input
						type="radio"
						name="target"
						value={choice.value}
						bind:group={target}
						class="mt-0.5 h-4 w-4 border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
					/>
					<span class="min-w-0 text-sm break-words text-[var(--dash-text)]">
						{choice.label}
						<span class="block text-xs text-[var(--dash-text-secondary)]">{choice.hint}</span>
					</span>
				</label>
			{/each}
		</div>
	{/if}

	{#if target === 'overwrite'}
		<div
			class="rounded-lg border border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)] p-3 text-xs text-[var(--dash-text)]"
		>
			<p class="font-medium">This can't be undone.</p>
			<ul class="mt-1 list-inside list-disc space-y-0.5">
				<li>Experience, projects, skills and CV versions are deleted and replaced.</li>
				<li>Share links to your CVs stop working, and you choose your public CV again.</li>
				<li>Uploaded documents and templates are replaced only if the file has them.</li>
				{#if contents.isFull}
					<li>Applications, stories and cheat sheets are replaced too.</li>
				{:else}
					<li>Applications, stories and cheat sheets stay.</li>
				{/if}
				<li>Salary expectations and job search settings stay.</li>
			</ul>
		</div>
	{/if}

	{#if target !== 'add'}
		<ArchiveJobs counts={contents.jobs} />
	{/if}

	<div class="flex justify-end">
		<button
			type="submit"
			disabled={submitting}
			class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{#if submitting}
				<Spinner size="w-4 h-4" />
				Importing...
			{:else if target === 'add'}
				Continue
			{:else if target === 'overwrite'}
				Replace profile
			{:else}
				Import
			{/if}
		</button>
	</div>
</form>
