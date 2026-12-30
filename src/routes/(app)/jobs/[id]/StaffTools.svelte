<script lang="ts">
	// Staff only: import the job again, re-parse, score, archive or delete it.
	import type { PageData } from './$types';
	import { enhance, type ActionResult } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBoxArchive,
		faChevronRight,
		faDownload,
		faGaugeHigh,
		faTrash,
		faWandMagicSparkles,
		type IconDefinition
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import CopyButton from '../../components/CopyButton.svelte';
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

	// One at a time: each of these changes the job the others work on.
	let running = $state<'parse' | 'score' | 'archive' | 'delete' | null>(null);
	let actionError = $state('');

	let showRematchConfirm = $state(false);
	let rematchFormEl: HTMLFormElement | undefined = $state();
	let showReparseConfirm = $state(false);
	let reparseFormEl: HTMLFormElement | undefined = $state();
	let showDeleteConfirm = $state(false);
	let deleteFormEl: HTMLFormElement | undefined = $state();

	let isArchived = $derived(job.status === 'archived');
	let canParse = $derived(!!(job.job_description || job.source_html_stripped));

	function start(action: NonNullable<typeof running>) {
		running = action;
		actionError = '';
	}

	/** Shows why an action failed, and says whether it did. */
	function failed(result: ActionResult, what: string): boolean {
		if (result.type !== 'failure' && result.type !== 'error') return false;
		const why =
			result.type === 'failure'
				? (result.data as { error?: string } | undefined)?.error
				: (result.error as { message?: string } | undefined)?.message;
		actionError = why ? `${what} failed: ${why}` : `${what} failed`;
		running = null;
		return true;
	}
</script>

<!-- One step of the chain. A step that can't run stays in place, greyed out. -->
{#snippet step(
	label: string,
	icon: IconDefinition,
	title: string,
	onclick: () => void,
	{ busy = false, unavailable = false, first = false } = {}
)}
	<div class="relative">
		{#if !first}
			<span
				class="absolute top-1/2 left-0 z-10 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-secondary)]"
				aria-hidden="true"
			>
				<FontAwesomeIcon icon={faChevronRight} class="h-2 w-2" />
			</span>
		{/if}
		<button
			type="button"
			{onclick}
			{title}
			disabled={unavailable || running !== null}
			aria-busy={busy}
			class="flex w-full flex-col items-center gap-1.5 px-2 py-3 text-sm text-[var(--dash-text)] transition-colors enabled:hover:bg-[var(--dash-bg-hover)] {busy
				? ''
				: 'disabled:opacity-40'}"
		>
			{#if busy}
				<Spinner size="w-4 h-4" />
			{:else}
				<FontAwesomeIcon {icon} class="h-4 w-4 text-[var(--dash-primary)]" />
			{/if}
			{label}
		</button>
	</div>
{/snippet}

<Card padding="lg">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
		<h2 class="flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
			Staff Tools
			{#if isArchived}
				<span
					class="rounded bg-[var(--dash-warning-light)] px-1.5 py-0.5 text-xs font-medium text-[var(--dash-warning)]"
				>
					Archived
				</span>
			{/if}
		</h2>
		<CopyButton text={String(job.id)} label={`#${job.id}`} size="sm" title="Copy the job ID" />
	</div>

	<!-- Each step runs the ones after it too. -->
	<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Run again from</p>
	<div
		class="mb-5 grid grid-cols-3 divide-x divide-[var(--dash-border)] overflow-hidden rounded-lg border border-[var(--dash-border)]"
	>
		{@render step(
			'Import',
			faDownload,
			job.source_url
				? 'Fetch the posting from its site again'
				: 'This job has no link to import from',
			() => (showRescrapeMonitor = true),
			{ unavailable: !job.source_url, first: true }
		)}
		{@render step(
			running === 'parse' ? 'Parsing…' : 'Parse',
			faWandMagicSparkles,
			canParse
				? 'Read the skills, salary and other fields from the stored description again'
				: 'This job has no stored description to read',
			() => (showReparseConfirm = true),
			{ busy: running === 'parse', unavailable: !canParse }
		)}
		{@render step(
			running === 'score' ? 'Scoring…' : 'Score',
			faGaugeHigh,
			match ? 'Score this job again' : 'Score this job',
			() => (match ? (showRematchConfirm = true) : rematchFormEl?.requestSubmit()),
			{ busy: running === 'score' }
		)}
	</div>

	{#if actionError}
		<p
			role="alert"
			class="mb-5 rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3 text-sm text-[var(--dash-error)]"
		>
			{actionError}
		</p>
	{/if}

	<StaffJobInfo {data} {job} {match} />

	<div
		class="-mx-6 mt-5 -mb-6 flex items-center justify-between border-t border-[var(--dash-border)] px-4 py-3 text-sm"
	>
		<form
			method="POST"
			action="?/archiveJob"
			use:enhance={() => {
				start('archive');
				return async ({ result, update }) => {
					if (failed(result, isArchived ? 'Unarchive' : 'Archive')) return;
					await update();
					running = null;
				};
			}}
		>
			<button
				type="submit"
				disabled={running !== null}
				class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg-hover)] hover:text-[var(--dash-text)] disabled:opacity-50"
				title={isArchived
					? 'Restore this job (sets status to published)'
					: 'Hide this job from listings and match counts'}
			>
				{#if running === 'archive'}
					<Spinner size="w-4 h-4" />
				{:else}
					<FontAwesomeIcon icon={faBoxArchive} class="h-4 w-4" />
				{/if}
				{isArchived ? 'Unarchive' : 'Archive'}
			</button>
		</form>

		<button
			type="button"
			onclick={() => (showDeleteConfirm = true)}
			disabled={running !== null}
			class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-error-light)] disabled:opacity-50"
			title="Permanently delete this job"
		>
			{#if running === 'delete'}
				<Spinner size="w-4 h-4" />
			{:else}
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
			{/if}
			Delete
		</button>
	</div>
</Card>

<!-- Sent by the buttons above, or by their confirmation. -->
<form
	bind:this={reparseFormEl}
	hidden
	method="POST"
	action="?/reparseJob"
	use:enhance={() => {
		start('parse');
		return async ({ result }) => {
			// Many fields changed: reload to show the fresh extraction.
			if (!failed(result, 'Parsing')) window.location.reload();
		};
	}}
></form>
<form
	bind:this={rematchFormEl}
	hidden
	method="POST"
	action="?/rematchJob"
	use:enhance={() => {
		start('score');
		return async ({ result, update }) => {
			if (failed(result, 'Scoring')) return;
			await update();
			running = null;
		};
	}}
></form>
<form
	bind:this={deleteFormEl}
	hidden
	method="POST"
	action="?/deleteJob"
	use:enhance={() => {
		start('delete');
		return async ({ result }) => {
			if (failed(result, 'Delete')) return;
			if (result.type === 'redirect') window.location.href = result.location;
		};
	}}
></form>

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
