<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCircleCheck, faRotateLeft } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../components/Card.svelte';
	import { jobClosing } from '#lib/job-closing.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let undoing = $state(false);
	let confirmUndo = $state(false);
	let undone = $derived(form && 'undone' in form ? form : null);
</script>

<svelte:head>
	<title>Jobs added — Smart Job Seeker</title>
</svelte:head>

<div class="max-w-3xl space-y-6 pb-8">
	<div>
		<a
			href={resolve('/(app)/jobs')}
			class="mb-2 inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			All jobs
		</a>
		<h1 class="text-xl font-semibold text-[var(--dash-text)]">
			{#if undone}
				Upload undone
			{:else if data.jobs.length === 1}
				1 job added
			{:else}
				{data.jobs.length} jobs added
			{/if}
		</h1>
		<p class="mt-1 text-sm text-[var(--dash-text-muted)]">
			{#if undone}
				Removed {undone.removed}
				{undone.removed === 1 ? 'job' : 'jobs'}.
				{#if (undone.kept ?? 0) > 0}
					{undone.kept} you have applied to {undone.kept === 1 ? 'stays' : 'stay'} with the application.
				{/if}
			{:else if data.jobs.length === 0}
				Nothing from this upload is left in your jobs.
			{:else}
				Each one is being matched against your profile, the same as jobs your import tasks find.
				Scores show up in your jobs list within a minute or two.
			{/if}
		</p>
	</div>

	{#if !undone && data.jobs.length > 0}
		<Card padding="none">
			<ul class="divide-y divide-[var(--dash-border)]">
				{#each data.jobs as job (job.id)}
					{@const closing = jobClosing(job.closes_on)}
					<li class="flex items-start gap-3 px-4 py-3">
						<FontAwesomeIcon
							icon={faCircleCheck}
							class="mt-0.5 h-4 w-4 flex-shrink-0 text-[var(--dash-success)]"
						/>
						<div class="min-w-0 flex-1">
							<a
								href={resolve('/(app)/jobs/[id]', { id: String(job.id) })}
								class="text-sm font-medium text-[var(--dash-text)] hover:text-[var(--dash-primary)] hover:underline"
							>
								{job.title || 'Untitled'}
							</a>
							<p class="text-xs text-[var(--dash-text-muted)]">
								{[job.company, job.office_location, closing?.text].filter(Boolean).join(' · ')}
							</p>
						</div>
					</li>
				{/each}
			</ul>
		</Card>

		<form
			method="POST"
			action="?/undo"
			use:enhance={() => {
				undoing = true;
				return async ({ update }) => {
					await update();
					undoing = false;
					confirmUndo = false;
				};
			}}
			class="flex items-center justify-between gap-3"
		>
			{#if confirmUndo}
				<p class="text-sm text-[var(--dash-text-secondary)]">
					Remove all {data.jobs.length} jobs this upload added?
				</p>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (confirmUndo = false)}
						class="rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						Keep them
					</button>
					<button
						type="submit"
						disabled={undoing}
						class="rounded-md bg-[var(--dash-error)] px-3 py-2 text-sm text-white transition-opacity hover:opacity-90 disabled:opacity-60"
					>
						{undoing ? 'Removing…' : 'Remove them'}
					</button>
				</div>
			{:else}
				<button
					type="button"
					onclick={() => (confirmUndo = true)}
					class="flex items-center gap-1.5 text-sm text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faRotateLeft} class="h-3 w-3" />
					Undo this upload
				</button>
				<a
					href={resolve('/(app)/jobs')}
					class="rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					Go to your jobs
				</a>
			{/if}
		</form>
	{:else}
		<div class="flex gap-2">
			<a
				href={resolve('/(app)/jobs/import/add')}
				class="rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Add jobs
			</a>
			<a
				href={resolve('/(app)/jobs')}
				class="rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				Go to your jobs
			</a>
		</div>
	{/if}
</div>
