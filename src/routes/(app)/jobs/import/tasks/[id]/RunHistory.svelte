<script lang="ts">
	// The earlier runs of the task, each opening to its jobs and logs.
	import RunDetails from './RunDetails.svelte';
	import type { TimeStyle } from './run-format';
	import { shownStatus } from '#lib/search-task-status.ts';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		relativeTime,
		getRunStatusColor,
		getRunStatusIcon,
		runStatusLabel,
		startedBy
	} from './run-format';
	import type { PageData } from './$types';
	import type { TaskRuns } from './task-runs.svelte';
	import { faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';

	let {
		runs,
		taskId,
		profileSkillLevels,
		time
	}: {
		runs: TaskRuns;
		taskId: number;
		profileSkillLevels: PageData['profileSkillLevels'];
		time: TimeStyle;
	} = $props();
</script>

<div class="overflow-hidden rounded-lg border border-[var(--dash-border)]">
	<div class="divide-y divide-[var(--dash-border)]">
		{#each runs.historyRuns as run (run.id)}
			{@const status = shownStatus(run.status, run.error_message)}
			<div
				class="bg-[var(--dash-card)] {runs.expandedRunId === run.id
					? 'border-l-2 border-l-[var(--dash-primary)]'
					: ''}"
			>
				<!-- Run header (clickable) -->
				<button
					onclick={() => runs.toggleRunExpanded(run.id)}
					class="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-[var(--dash-bg)]"
				>
					{#if runs.expandedRunId === run.id}
						<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3 text-[var(--dash-text-muted)]" />
					{:else}
						<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3 text-[var(--dash-text-muted)]" />
					{/if}

					<div
						class={`flex h-6 w-6 items-center justify-center rounded-full ${
							status === 'running' || status === 'queued'
								? 'bg-[var(--dash-primary-light)]'
								: status === 'success'
									? 'bg-[var(--dash-success-light)]'
									: status === 'blocked' || status === 'partial'
										? 'bg-[var(--dash-warning-light)]'
										: 'bg-[var(--dash-error-light)]'
						}`}
					>
						{#key status}
							{#if status === 'running' || status === 'queued'}
								<Spinner size="w-3 h-3" color="var(--dash-primary)" />
							{:else}
								<FontAwesomeIcon
									icon={getRunStatusIcon(status)}
									class="h-3 w-3 {getRunStatusColor(status)}"
								/>
							{/if}
						{/key}
					</div>

					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-2">
							<span class={`font-medium ${getRunStatusColor(status)}`}>
								{runStatusLabel(status)}
							</span>
							{#if run.jobs_found !== null}
								<span class="text-sm text-[var(--dash-text-secondary)]">
									• {run.jobs_found} new {run.jobs_found === 1 ? 'job' : 'jobs'}
								</span>
							{/if}
							{#if run.error_message && status !== 'success'}
								<span
									class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
								>
									{run.error_message}
								</span>
							{/if}
						</div>
						<div class="flex items-center gap-1 text-sm text-[var(--dash-text-muted)]">
							{relativeTime(run.started_at, time)}
							<span class="text-[var(--dash-text-muted)]">•</span>
							<span>{startedBy(run.triggered_by)}</span>
						</div>
					</div>
				</button>

				<!-- Expanded details (tabs: Items / Logs) -->
				{#if runs.expandedRunId === run.id}
					<RunDetails {run} {runs} {taskId} {profileSkillLevels} {time} />
				{/if}
			</div>
		{/each}
	</div>
</div>
