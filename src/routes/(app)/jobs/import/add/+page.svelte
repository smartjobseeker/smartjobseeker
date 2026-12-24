<script lang="ts">
	import type { ActionData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCopy } from '@fortawesome/free-solid-svg-icons';
	import PastedJobForm from '../../../components/PastedJobForm.svelte';
	import { jobsView } from '../../../components/jobs-view.svelte';
	import PostingList from './PostingList.svelte';
	import TableMapping from './TableMapping.svelte';
	import type { FoundPostings, FoundTable } from '#lib/found-postings.ts';

	let { form }: { form: ActionData } = $props();

	/** Several postings found in one paste or file: listed instead of the form. */
	let found = $state<FoundPostings | null>(null);
	/** A spreadsheet, whose columns are mapped before its rows are listed. */
	let table = $state<FoundTable | null>(null);

	let duplicate = $derived(form && 'duplicate' in form ? form.duplicate : null);
	let error = $derived(form && 'error' in form ? form.error : null);
</script>

<svelte:head>
	<title>Add jobs — Smart Job Seeker</title>
</svelte:head>

{#if found}
	{#key found}
		<PostingList
			{found}
			{error}
			onBack={() => (found = null)}
			backLabel={table ? 'Back to the columns' : 'Back to paste'}
		/>
	{/key}
{:else if table}
	{#key table}
		<TableMapping {table} onBack={() => (table = null)} onDone={(f) => (found = f)} />
	{/key}
{:else}
	<PastedJobForm
		title="Add jobs"
		intro="Paste a job posting from any site, or a recruiter's mail or a document with several, or upload the file: a spreadsheet of jobs or a saved job page works too. We pull out the title, company, salary and skills, you check them, and each job is matched against your profile like one your import tasks found."
		onSeveral={(f) => {
			if (f.table) table = f.table;
			else found = f;
		}}
		backHref={jobsView.href}
		backLabel="Jobs"
		cancelHref={jobsView.href}
		submitLabel="Add job"
		submittingLabel="Adding…"
		{error}
	>
		{#snippet notice()}
			{#if duplicate}
				<!-- The next press of "Add job" adds it anyway. -->
				<input type="hidden" name="add_anyway" value="1" />
				<div
					class="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-[var(--dash-warning-bg,rgba(234,179,8,0.12))] px-3 py-2.5"
				>
					<FontAwesomeIcon icon={faCopy} class="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500" />
					<p class="text-sm text-[var(--dash-text-secondary)]">
						You already have this job:
						<a
							href={resolve('/(app)/jobs/[id]', { id: String(duplicate.id) })}
							class="text-[var(--dash-primary)] hover:underline"
						>
							{duplicate.title || 'Untitled'}{duplicate.company ? ` at ${duplicate.company}` : ''}
						</a>. If this is a different opening, press Add job again to add it anyway.
					</p>
				</div>
			{/if}
		{/snippet}
	</PastedJobForm>
{/if}
