<script lang="ts">
	// The jobs and the logs of one run, on two tabs.
	import RunJobItem from './RunJobItem.svelte';
	import type { TimeStyle } from './run-format';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { resolve } from '$app/paths';
	import { formatTime as fmtTime } from '#lib/format-date.ts';
	import { missedFiltersNote } from '#lib/import-tasks/filter-outcome.ts';
	import { getLogLevelColor, type Run } from './run-format';
	import type { PageData } from './$types';
	import type { TaskRuns } from './task-runs.svelte';

	let {
		run,
		runs,
		taskId,
		profileSkillLevels,
		time,
		standalone = false
	}: {
		run: Run;
		runs: TaskRuns;
		taskId: number;
		profileSkillLevels: PageData['profileSkillLevels'];
		time: TimeStyle;
		/** The run on top of the task's page, rather than one under its row in the history. */
		standalone?: boolean;
	} = $props();

	const { tf, tz } = $derived(time);
	const filtersNote = $derived(
		[missedFiltersNote(run.filter_outcome), ...(run.filter_outcome?.notes ?? [])]
			.filter(Boolean)
			.join(' ')
	);

	/** The settings the run went with, which may not be the task's any more. */
	const ranWith = $derived.by(() => {
		const settings = run.settings;
		if (!settings) return [];
		return [
			settings.max_jobs && `max: ${settings.max_jobs}`,
			settings.skip_first && `skip first: ${settings.skip_first}`,
			settings.skip_existing && 'skip duplicates',
			settings.stop_after_duplicates && `stop after: ${settings.stop_after_duplicates} duplicates`,
			settings.browser_provider
		].filter(Boolean);
	});

	const showLogs = $derived(runs.runTabView[run.id] === 'logs');
	function openJobs() {
		runs.runTabView[run.id] = 'jobs';
		// On the page itself, that would move the page under the reader.
		if (!standalone) runs.scrollJobsToProcessing(run.id);
	}
	function openLogs() {
		runs.runTabView[run.id] = 'logs';
		runs.logAutoScroll[run.id] = true;
		runs.scrollLogToBottom(run.id);
	}
</script>

<div
	class="{standalone
		? 'overflow-hidden rounded-lg border border-[var(--dash-border)]'
		: 'border-t border-[var(--dash-border)]'} bg-[var(--dash-bg)]"
>
	<!-- Tab buttons. The run on top shows its jobs, and keeps its log behind a link. -->
	{#if !standalone}
		<div class="flex border-b border-[var(--dash-border)]">
			<button
				onclick={openJobs}
				class={`px-4 py-2 text-sm font-medium transition-colors ${
					!runs.runTabView[run.id] || runs.runTabView[run.id] === 'jobs'
						? 'border-b-2 border-[var(--dash-primary)] text-[var(--dash-primary)]'
						: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'
				}`}
			>
				Jobs
			</button>
			<button
				onclick={openLogs}
				class={`px-4 py-2 text-sm font-medium transition-colors ${
					runs.runTabView[run.id] === 'logs'
						? 'border-b-2 border-[var(--dash-primary)] text-[var(--dash-primary)]'
						: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'
				}`}
			>
				Logs
			</button>
		</div>
	{/if}

	<!-- Jobs view -->
	{#if !runs.runTabView[run.id] || runs.runTabView[run.id] === 'jobs'}
		<div class="flex items-center justify-between px-4 py-2">
			<div class="flex items-center gap-3">
				{#if runs.runItems[run.id]?.stats}
					{@const stats = runs.runItems[run.id].stats}
					<div class="flex gap-3 text-xs">
						<span class="text-[var(--dash-text-muted)]">
							{stats.total}
							total
						</span>
						{#if stats.new > 0}
							<span class="text-[var(--dash-success)]">{stats.new} new</span>
						{/if}
						{#if stats.existing > 0}
							<span class="text-[var(--dash-text-secondary)]">
								{stats.existing}
								existing
							</span>
						{/if}
						{#if stats.processing > 0}
							<span class="text-[var(--dash-primary)]">
								{stats.processing}
								processing
							</span>
						{/if}
						{#if stats.pending > 0}
							<span class="text-[var(--dash-text-muted)]">
								{stats.pending}
								pending
							</span>
						{/if}
						{#if stats.skipped > 0}
							<span class="text-[var(--dash-warning)]">
								{stats.skipped}
								skipped
							</span>
						{/if}
						{#if stats.error > 0}
							<span class="text-[var(--dash-error)]">
								{stats.error}
								errors
							</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<div
			data-jobs-container={run.id}
			class="border-t border-[var(--dash-border)] {standalone
				? ''
				: 'max-h-[70vh] overflow-y-auto'}"
		>
			{#if !runs.runItems[run.id]?.items || runs.runItems[run.id].items.length === 0}
				<div class="p-4 text-center text-sm text-[var(--dash-text-muted)]">
					<!-- Only the first time: they are asked for again every 2 seconds. -->
					{#if runs.loadingItems[run.id] && !runs.runItems[run.id]}
						Loading jobs...
					{:else if run.finished_at}
						No jobs imported
					{:else}
						No jobs discovered yet
					{/if}
				</div>
			{:else}
				<div class="divide-y divide-[var(--dash-border)]">
					{#each runs.runItems[run.id].items as item (item.id)}
						<RunJobItem
							{item}
							{run}
							{profileSkillLevels}
							expanded={runs.expandedItemId === item.id}
							ontoggle={() => runs.toggleItemExpanded(item.id)}
						/>
					{/each}
				</div>
			{/if}
		</div>
	{:else if runs.runTabView[run.id] === 'logs'}
		<!-- Logs view -->
		<div class="flex items-center justify-between px-4 py-2">
			<div class="flex items-center gap-2">
				<span class="text-sm font-medium text-[var(--dash-text)]">Logs</span>
				<select
					bind:value={runs.logLevelFilter}
					onchange={() => {
						runs.runLogs[run.id] = [];
						runs.loadRunLogs(run.id);
					}}
					class="rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-text)]"
				>
					<option value="debug">Debug</option>
					<option value="info">Info</option>
					<option value="warn">Warn</option>
					<option value="error">Error</option>
				</select>
			</div>
			{#if runs.loadingLogs[run.id]}
				<Spinner size="w-3 h-3" color="var(--dash-text-muted)" />
			{/if}
		</div>

		<div
			bind:this={runs.logContainerRefs[run.id]}
			onscroll={(e) => runs.handleLogScroll(run.id, e)}
			class="overflow-y-auto border-t border-[var(--dash-border)] {standalone
				? 'max-h-64'
				: 'max-h-[70vh]'}"
		>
			{#if !runs.runLogs[run.id] || runs.runLogs[run.id].length === 0}
				<div class="p-4 text-center text-sm text-[var(--dash-text-muted)]">
					{#if runs.loadingLogs[run.id]}
						Loading logs...
					{:else}
						No logs available
					{/if}
				</div>
			{:else}
				<div class="divide-y divide-[var(--dash-border)]/60 p-2 font-mono text-xs">
					{#each runs.runLogs[run.id] as log (log.id)}
						<div
							class="flex flex-wrap items-start gap-x-2 rounded px-1 py-1.5 hover:bg-[var(--dash-bg)] sm:flex-nowrap"
						>
							<span class="whitespace-nowrap text-[var(--dash-text-muted)]">
								{fmtTime(log.timestamp, tf, { timezone: tz || null })}
							</span>
							<span class={`w-12 uppercase ${getLogLevelColor(log.level)}`}>
								{log.level}
							</span>
							<span class="w-full min-w-0 break-all text-[var(--dash-text)] sm:w-auto sm:flex-1">
								{log.message}
							</span>
							{#if log.screenshot_path}
								<a
									href={resolve('/api/import-tasks/[id]/runs/[runId]/screenshots/[name]', {
										id: String(taskId),
										runId: String(run.id),
										name: String(log.screenshot_path)
									})}
									target="_blank"
									rel="noopener"
									class="flex-shrink-0"
									title="Open debug screenshot"
								>
									<img
										src="/api/import-tasks/{taskId}/runs/{run.id}/screenshots/{log.screenshot_path}"
										alt="screenshot"
										class="h-12 w-auto rounded border border-[var(--dash-border)]"
										loading="lazy"
									/>
								</a>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	{#if filtersNote}
		<p
			class="border-t border-[var(--dash-border)] px-4 py-2 text-xs text-[var(--dash-text-secondary)]"
		>
			{filtersNote}
		</p>
	{/if}

	<!-- What to name when asking about this run, and what it went with. -->
	<div
		class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--dash-border)] px-4 py-2 text-xs text-[var(--dash-text-muted)]"
	>
		<span class="flex items-center gap-1">
			Run <span class="font-mono">#{run.id}</span>
			<button
				type="button"
				onclick={() => runs.copyRunId(run.id)}
				class="p-0.5 transition-colors hover:text-[var(--dash-primary)]"
				aria-label="Copy run ID"
			>
				<FontAwesomeIcon
					icon={runs.copiedRunId === run.id ? faCheck : faCopy}
					class="h-3 w-3 {runs.copiedRunId === run.id ? 'text-green-600' : ''}"
				/>
			</button>
		</span>
		{#if standalone}
			<button
				type="button"
				onclick={showLogs ? openJobs : openLogs}
				class="ml-auto text-[var(--dash-primary)] hover:underline"
			>
				{showLogs ? 'Show jobs' : 'Show log'}
			</button>
		{:else}
			{#each ranWith as setting (setting)}
				<span>{setting}</span>
			{/each}
		{/if}
	</div>
</div>
