<script lang="ts">
	// The posting's text. A job added by hand can have it edited here, with the option
	// to read the job's fields from the new text again.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPenToSquare, faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';
	import PostingMarkdown from './PostingMarkdown.svelte';

	let {
		job,
		canEditContent,
		onSaved
	}: {
		job: PageData['job'];
		canEditContent: PageData['canEditContent'];
		onSaved: (description: string) => void;
	} = $props();

	// Description editing (manually-created jobs only)
	let isEditingDescription = $state(false);
	// Filled from the job when editing starts; see startEditingDescription.
	let descriptionDraft = $state('');
	let isSavingDescription = $state(false);
	let descriptionError = $state('');
	let showSaveReparseConfirm = $state(false);
	let descriptionFormEl: HTMLFormElement | undefined = $state();
	// Set just before submit so one form serves both buttons.
	let descriptionReparse = $state('0');

	function startEditingDescription() {
		descriptionDraft = job.job_description ?? '';
		descriptionError = '';
		isEditingDescription = true;
	}
</script>

<!-- Job Description -->
{#if job.job_description || canEditContent}
	<!-- Where the application overview's "Add the posting" lands. -->
	<div id="description" class="scroll-mt-20"></div>
	<Card padding="lg">
		<div class="mb-4 flex items-start justify-between gap-4">
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">Job Description</h2>
			{#if canEditContent && !isEditingDescription}
				<button
					type="button"
					onclick={startEditingDescription}
					class="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={faPenToSquare} class="h-3.5 w-3.5" />
					{job.job_description ? 'Edit' : 'Add description'}
				</button>
			{/if}
		</div>

		{#if isEditingDescription}
			<form
				bind:this={descriptionFormEl}
				method="POST"
				action="?/updateDescription"
				use:enhance={({ formData }) => {
					// Set here rather than via a hidden input: the flag is decided
					// by which button submitted, and a bound input wouldn't have
					// flushed to the DOM before requestSubmit().
					formData.set('reparse', descriptionReparse);
					isSavingDescription = true;
					descriptionError = '';
					return async ({ result }) => {
						isSavingDescription = false;
						if (result.type === 'failure') {
							descriptionError = (result.data as { error?: string })?.error || 'Save failed';
							return;
						}
						if (descriptionReparse === '1') {
							// Re-parse rewrote most fields — reload to show them.
							window.location.reload();
							return;
						}
						onSaved(descriptionDraft.trim());
						isEditingDescription = false;
					};
				}}
			>
				<textarea
					name="description"
					bind:value={descriptionDraft}
					rows="12"
					disabled={isSavingDescription}
					class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 font-mono text-sm leading-relaxed text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
				></textarea>

				{#if descriptionError}
					<p class="mt-2 text-sm text-red-500">{descriptionError}</p>
				{/if}

				<div class="mt-3 flex flex-wrap items-center gap-2">
					<button
						type="submit"
						disabled={isSavingDescription}
						onclick={() => (descriptionReparse = '0')}
						aria-label="Save description"
						class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						{#if isSavingDescription && descriptionReparse === '0'}
							<Spinner size="w-4 h-4" />
						{/if}
						Save
					</button>

					<button
						type="button"
						disabled={isSavingDescription}
						onclick={() => (showSaveReparseConfirm = true)}
						class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
						title="Save, then re-extract skills, salary and other fields from the new text and re-score the job"
					>
						{#if isSavingDescription && descriptionReparse === '1'}
							<Spinner size="w-4 h-4" />
						{:else}
							<FontAwesomeIcon icon={faWandMagicSparkles} class="h-4 w-4" />
						{/if}
						{isSavingDescription && descriptionReparse === '1'
							? 'Re-parsing...'
							: 'Save & re-parse'}
					</button>

					<button
						type="button"
						disabled={isSavingDescription}
						onclick={() => (isEditingDescription = false)}
						class="rounded-lg px-4 py-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
					>
						Cancel
					</button>
				</div>
			</form>
		{:else if job.job_description}
			<!--
              Two authors, one field: the scraper writes stripped HTML and the
              assistant writes markdown. Rendered as plain text this showed the
              assistant's `**headings**` as literal asterisks; rendered as
              markdown without normalizePostingMarkdown it would show the
              scraper's indented lists as code blocks. See posting-markdown.ts.
            -->
			<PostingMarkdown text={job.job_description} />
		{:else}
			<p class="text-sm text-[var(--dash-text-muted)]">This job has no description yet.</p>
		{/if}
	</Card>
{/if}

<ConfirmModal
	isOpen={showSaveReparseConfirm}
	title="Save & Re-parse"
	message="Save the description, then re-extract the title, skills, location, salary and other fields from it — overwriting the current values, including any you set by hand. Uses AI usage and re-scores the job afterwards."
	confirmLabel="Save & re-parse"
	variant="primary"
	onCancel={() => (showSaveReparseConfirm = false)}
	onConfirm={() => {
		showSaveReparseConfirm = false;
		descriptionReparse = '1';
		descriptionFormEl?.requestSubmit();
	}}
/>
