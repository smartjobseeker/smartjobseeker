<script lang="ts">
	import type { ActionData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCopy } from '@fortawesome/free-solid-svg-icons';
	import PastedJobForm from '../../../components/PastedJobForm.svelte';

	let { form }: { form: ActionData } = $props();

	let duplicate = $derived(form && 'duplicate' in form ? form.duplicate : null);
	let error = $derived(form && 'error' in form ? form.error : null);
</script>

<svelte:head>
	<title>Add a job — Smart Job Seeker</title>
</svelte:head>

<PastedJobForm
	title="Add a job"
	intro="Paste a job posting from any site, a recruiter's mail or a document. We pull out the title, company, salary and skills, you check them, and the job is matched against your profile like one your import tasks found."
	backHref={resolve('/(app)/jobs')}
	backLabel="All jobs"
	cancelHref={resolve('/(app)/jobs')}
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
