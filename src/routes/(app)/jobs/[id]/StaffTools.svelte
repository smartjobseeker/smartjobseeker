<script lang="ts">
	// Staff only: import the job again, re-parse, score, archive or delete it.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBoxArchive,
		faSearch,
		faSync,
		faTrash,
		faWandMagicSparkles
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';
	import StaffJobInfo from './StaffJobInfo.svelte';

	let {
		data,
		job,
		match,
		showRescrapeMonitor = $bindable()
	}: {
		data: PageData;
		job: PageData['job'];
		match: PageData['match'];
		showRescrapeMonitor: boolean;
	} = $props();

	let isRematching = $state(false);
	let rematchError = $state('');
	let showRematchConfirm = $state(false);
	let rematchFormEl: HTMLFormElement | undefined = $state();

	// Staff re-parse (re-extract structured fields from stored content)
	let isReparsing = $state(false);
	let reparseError = $state('');
	let showReparseConfirm = $state(false);
	let reparseFormEl: HTMLFormElement | undefined = $state();

	// Staff archive / delete
	let isArchiving = $state(false);
	let staffActionError = $state('');
	let showDeleteConfirm = $state(false);
	let deleteFormEl: HTMLFormElement | undefined = $state();
	let isArchived = $derived(job.status === 'archived');
</script>

<Card padding="lg">
	<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Staff Tools</h2>

	<!-- Action buttons -->
	<div class="mb-4 flex flex-wrap gap-2">
		{#if job.source_url}
			<button
				type="button"
				onclick={() => (showRescrapeMonitor = true)}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				title="Re-fetch job data from source"
			>
				<FontAwesomeIcon icon={faSync} class="h-4 w-4" />
				Import again
			</button>
		{/if}

		{#if job.job_description || job.source_html_stripped}
			<form
				bind:this={reparseFormEl}
				method="POST"
				action="?/reparseJob"
				use:enhance={() => {
					isReparsing = true;
					reparseError = '';
					return async ({ result }) => {
						if (result.type === 'failure') {
							reparseError = (result.data as { error?: string })?.error || 'Re-parse failed';
							isReparsing = false;
						} else {
							// Many fields changed — reload to show the fresh extraction.
							window.location.reload();
						}
					};
				}}
			>
				<button
					type="button"
					onclick={() => (showReparseConfirm = true)}
					disabled={isReparsing}
					class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
					title="Re-extract fields (skills, salary, etc.) from the stored description — no re-fetch"
				>
					{#if isReparsing}
						<Spinner size="w-4 h-4" />
					{:else}
						<FontAwesomeIcon icon={faWandMagicSparkles} class="h-4 w-4" />
					{/if}
					{isReparsing ? 'Re-parsing...' : 'Re-parse'}
				</button>
			</form>
		{/if}

		<form
			bind:this={rematchFormEl}
			method="POST"
			action="?/rematchJob"
			use:enhance={() => {
				isRematching = true;
				rematchError = '';
				return async ({ result, update }) => {
					if (result.type === 'failure') {
						rematchError = (result.data as { error?: string })?.error || 'Scoring failed';
						isRematching = false;
					} else {
						await update();
						isRematching = false;
					}
				};
			}}
		>
			<button
				type={match ? 'button' : 'submit'}
				onclick={match ? () => (showRematchConfirm = true) : undefined}
				disabled={isRematching}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
				title={match ? 'Re-run AI scoring for this job' : 'Run AI scoring for this job'}
			>
				{#if isRematching}
					<Spinner size="w-4 h-4" />
				{:else}
					<FontAwesomeIcon icon={match ? faSync : faSearch} class="h-4 w-4" />
				{/if}
				{isRematching ? 'Scoring...' : match ? 'Re-score' : 'Score'}
			</button>
		</form>

		<!-- Archive / Unarchive -->
		<form
			method="POST"
			action="?/archiveJob"
			use:enhance={() => {
				isArchiving = true;
				staffActionError = '';
				return async ({ result, update }) => {
					if (result.type === 'failure') {
						staffActionError = (result.data as { error?: string })?.error || 'Archive failed';
					} else {
						await update();
					}
					isArchiving = false;
				};
			}}
		>
			<button
				type="submit"
				disabled={isArchiving}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
				title={isArchived
					? 'Restore this job (sets status to published)'
					: 'Hide this job from listings and match counts'}
			>
				{#if isArchiving}
					<Spinner size="w-4 h-4" />
				{:else}
					<FontAwesomeIcon icon={faBoxArchive} class="h-4 w-4" />
				{/if}
				{isArchived ? 'Unarchive' : 'Archive'}
			</button>
		</form>

		<!-- Delete -->
		<form
			bind:this={deleteFormEl}
			method="POST"
			action="?/deleteJob"
			use:enhance={() => {
				staffActionError = '';
				return async ({ result }) => {
					if (result.type === 'failure') {
						staffActionError = (result.data as { error?: string })?.error || 'Delete failed';
					} else if (result.type === 'redirect') {
						window.location.href = result.location;
					}
				};
			}}
		>
			<button
				type="button"
				onclick={() => (showDeleteConfirm = true)}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-error)] px-4 py-2 text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-error-light)]"
				title="Permanently delete this job"
			>
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
				Delete
			</button>
		</form>
	</div>

	<!-- Re-match Error -->
	{#if rematchError}
		<div class="mb-4 rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
			<p class="text-sm text-[var(--dash-error)]">
				<strong>Scoring failed:</strong>
				{rematchError}
			</p>
		</div>
	{/if}

	<!-- Re-parse Error -->
	{#if reparseError}
		<div class="mb-4 rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
			<p class="text-sm text-[var(--dash-error)]">
				<strong>Re-parse failed:</strong>
				{reparseError}
			</p>
		</div>
	{/if}

	<!-- Archive / Delete Error -->
	{#if staffActionError}
		<div class="mb-4 rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
			<p class="text-sm text-[var(--dash-error)]">
				{staffActionError}
			</p>
		</div>
	{/if}

	<StaffJobInfo {data} {job} {match} />
</Card>

<ConfirmModal
	isOpen={showRematchConfirm}
	title="Re-score Job"
	message="This will re-run AI scoring for this job, replacing the current score. This uses AI usage."
	confirmLabel="Re-score"
	variant="primary"
	onCancel={() => (showRematchConfirm = false)}
	onConfirm={() => {
		showRematchConfirm = false;
		rematchFormEl?.requestSubmit();
	}}
/>

<ConfirmModal
	isOpen={showReparseConfirm}
	title="Re-parse Job"
	message="Re-extract skills, location, salary and other fields from the stored description, overwriting the current values for all users. Uses AI usage and re-scores the job afterwards."
	confirmLabel="Re-parse"
	variant="primary"
	onCancel={() => (showReparseConfirm = false)}
	onConfirm={() => {
		showReparseConfirm = false;
		reparseFormEl?.requestSubmit();
	}}
/>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Job"
	message={`Permanently delete "${job.title}"? This removes the job for all users and cannot be undone. Use Archive instead to just hide it.`}
	confirmLabel="Delete"
	variant="destructive"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		deleteFormEl?.requestSubmit();
	}}
/>
