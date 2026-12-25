<script lang="ts">
	// What the posting says about the company. Editable on a job added by hand.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPenToSquare } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import PostingMarkdown from './PostingMarkdown.svelte';

	let {
		job,
		canEditContent,
		onSaved
	}: {
		job: PageData['job'];
		canEditContent: PageData['canEditContent'];
		onSaved: (description: string | null) => void;
	} = $props();

	// Company-profile editing. Its own editor rather than a field on the header
	// form: it is long-form prose in its own card, and unlike the description it
	// is NOT parse input, so it has no re-parse variant.
	let isEditingCompany = $state(false);
	let companyDraft = $state('');
	let isSavingCompany = $state(false);
	let companyError = $state('');

	function startEditingCompany() {
		companyDraft = job.company_description ?? '';
		companyError = '';
		isEditingCompany = true;
	}
</script>

<!-- Company Description -->
{#if job.company_description || canEditContent}
	<Card padding="lg">
		<div class="mb-4 flex items-start justify-between gap-4">
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">
				About {job.company || 'the Company'}
			</h2>
			{#if canEditContent && !isEditingCompany}
				<button
					type="button"
					onclick={startEditingCompany}
					class="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={faPenToSquare} class="h-3.5 w-3.5" />
					{job.company_description ? 'Edit' : 'Add company profile'}
				</button>
			{/if}
		</div>

		{#if isEditingCompany}
			<form
				method="POST"
				action="?/updateCompanyDescription"
				use:enhance={() => {
					isSavingCompany = true;
					companyError = '';
					return async ({ result }) => {
						isSavingCompany = false;
						if (result.type === 'failure') {
							companyError = (result.data as { error?: string })?.error || 'Save failed';
							return;
						}
						onSaved(companyDraft.trim() || null);
						isEditingCompany = false;
					};
				}}
			>
				<textarea
					name="company_description"
					bind:value={companyDraft}
					rows="8"
					disabled={isSavingCompany}
					aria-label="About the company"
					class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-sm leading-relaxed text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
				></textarea>

				<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
					Who the company is, not what the role is. Leave empty to remove it.
				</p>

				{#if companyError}
					<p class="mt-2 text-sm text-red-500">{companyError}</p>
				{/if}

				<div class="mt-3 flex flex-wrap items-center gap-2">
					<button
						type="submit"
						disabled={isSavingCompany}
						class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						{#if isSavingCompany}
							<Spinner size="w-4 h-4" />
						{/if}
						Save
					</button>

					<button
						type="button"
						disabled={isSavingCompany}
						onclick={() => (isEditingCompany = false)}
						class="rounded-lg px-4 py-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
					>
						Cancel
					</button>
				</div>
			</form>
		{:else if job.company_description}
			<PostingMarkdown text={job.company_description} />
		{:else}
			<p class="text-sm text-[var(--dash-text-muted)]">Nothing about the company yet.</p>
		{/if}
	</Card>
{/if}
