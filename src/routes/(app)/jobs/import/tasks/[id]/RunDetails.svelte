<script lang="ts">
	// The jobs and the logs of one run, on two tabs.
	import RunJobItem from './RunJobItem.svelte';
	import type { TimeStyle } from './run-format';
	import Spinner from '#lib/components/Spinner.svelte';
	import { resolve } from '$app/paths';
	import { formatTime as fmtTime } from '#lib/format-date.ts';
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
		/** In a frame of its own, rather than under the run's row in the history. */
		standalone?: boolean;
	} = $props();

	const { tf, tz } = $derived(time);
</script>

<div
	class="{standalone
		? 'overflow-hidden rounded-lg border border-[var(--dash-border)]'
		: 'border-t border-[var(--dash-border)]'} bg-[var(--dash-bg)]"
>
	<!-- Tab buttons -->
	<div class="flex border-b border-[var(--dash-border)]">
		<button
			onclick={() => {
				runs.runTabView[run.id] = 'jobs';
				runs.scrollJobsToProcessing(run.id);
			}}
			class={`px-4 py-2 text-sm font-medium transition-colors ${
				!runs.runTabView[run.id] || runs.runTabView[run.id] === 'jobs'
					? 'border-b-2 border-[var(--dash-primary)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'
			}`}
		>
			Jobs
			{#if runs.runItems[run.id]?.stats}
				<span class="ml-1 text-xs text-[var(--dash-text-muted)]">
					({runs.runItems[run.id].stats.new} new / {runs.runItems[run.id].stats.total}
					total)
				</span>
			{/if}
		</button>
		<button
			onclick={() => {
				runs.runTabView[run.id] = 'logs';
				runs.logAutoScroll[run.id] = true;
				runs.scrollLogToBottom(run.id);
			}}
			class={`px-4 py-2 text-sm font-medium transition-colors ${
				runs.runTabView[run.id] === 'logs'
					? 'border-b-2 border-[var(--dash-primary)] text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'
			}`}
		>
			Logs
		</button>
	</div>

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
			class="max-h-80 overflow-y-auto border-t border-[var(--dash-border)]"
		>
			{#if !runs.runItems[run.id]?.items || runs.runItems[run.id].items.length === 0}
				<div class="p-4 text-center text-sm text-[var(--dash-text-muted)]">
					{#if runs.loadingItems[run.id]}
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
			class="max-h-64 overflow-y-auto border-t border-[var(--dash-border)]"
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
</div>
