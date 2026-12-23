<script lang="ts">
	// The earlier runs of the task, each opening to its jobs and logs.
	import RunDetails from './RunDetails.svelte';
	import type { TimeStyle } from './run-format';
	import Card from '../../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { relativeTime, getRunStatusColor, getRunStatusIcon } from './run-format';
	import type { PageData } from './$types';
	import type { TaskRuns } from './task-runs.svelte';
	import {
		faCheck,
		faChevronDown,
		faChevronRight,
		faCopy,
		faHistory
	} from '@fortawesome/free-solid-svg-icons';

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

<Card>
	<div class="flex items-center gap-2 border-b border-[var(--dash-border)] p-4">
		<FontAwesomeIcon icon={faHistory} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
		<h2 class="font-medium text-[var(--dash-text)]">Run History</h2>
	</div>

	{#if runs.historyRuns.length === 0}
		<div class="p-8 text-center text-[var(--dash-text-secondary)]">
			<p>No completed runs yet.</p>
		</div>
	{:else}
		<div class="divide-y divide-[var(--dash-border)]">
			{#each runs.historyRuns as run (run.id)}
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
							<FontAwesomeIcon
								icon={faChevronRight}
								class="h-3 w-3 text-[var(--dash-text-muted)]"
							/>
						{/if}

						<div
							class={`flex h-6 w-6 items-center justify-center rounded-full ${
								run.status === 'running' || run.status === 'queued'
									? 'bg-[var(--dash-primary-light)]'
									: run.status === 'success'
										? 'bg-[var(--dash-success-light)]'
										: run.status === 'blocked' || run.status === 'partial'
											? 'bg-[var(--dash-warning-light)]'
											: 'bg-[var(--dash-error-light)]'
							}`}
						>
							{#key run.status}
								{#if run.status === 'running' || run.status === 'queued'}
									<Spinner size="w-3 h-3" color="var(--dash-primary)" />
								{:else}
									<FontAwesomeIcon
										icon={getRunStatusIcon(run.status)}
										class="h-3 w-3 {getRunStatusColor(run.status)}"
									/>
								{/if}
							{/key}
						</div>

						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2">
								<span class={`font-medium capitalize ${getRunStatusColor(run.status)}`}>
									{run.status}
								</span>
								{#if run.jobs_found !== null}
									<span class="text-sm text-[var(--dash-text-secondary)]">
										• {run.jobs_found} new {run.jobs_found === 1 ? 'job' : 'jobs'}
									</span>
								{/if}
								{#if run.error_message && run.status !== 'success'}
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
								<span class="capitalize">{run.triggered_by}</span>
								<span class="text-[var(--dash-text-muted)]">•</span>
								<span class="font-mono text-xs">#{run.id}</span>
								<span
									role="button"
									tabindex="0"
									onclick={(e) => {
										e.stopPropagation();
										runs.copyRunId(run.id);
									}}
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.stopPropagation();
											e.preventDefault();
											runs.copyRunId(run.id);
										}
									}}
									class="cursor-pointer p-0.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
									aria-label="Copy run ID"
								>
									<FontAwesomeIcon
										icon={runs.copiedRunId === run.id ? faCheck : faCopy}
										class="h-3 w-3 {runs.copiedRunId === run.id ? 'text-green-600' : ''}"
									/>
								</span>
								{#if runs.copiedRunId === run.id}
									<span class="text-xs text-green-600">Copied!</span>
								{/if}
							</div>
							{#if run.settings}
								<div class="mt-0.5 flex flex-wrap items-center gap-1.5">
									{#if run.settings.max_jobs}
										<span
											class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
										>
											max: {run.settings.max_jobs}
										</span>
									{/if}
									{#if run.settings.skip_first}
										<span
											class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
										>
											skip first: {run.settings.skip_first}
										</span>
									{/if}
									{#if run.settings.skip_existing}
										<span
											class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
										>
											skip duplicates
										</span>
									{/if}
									{#if run.settings.stop_after_duplicates}
										<span
											class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
										>
											stop after: {run.settings.stop_after_duplicates}
											duplicates
										</span>
									{/if}
									{#if run.settings.browser_provider}
										<span
											class="inline-flex items-center rounded bg-[var(--dash-bg)] px-1.5 py-0 text-xs text-[var(--dash-text-muted)]"
										>
											{run.settings.browser_provider}
										</span>
									{/if}
								</div>
							{/if}
						</div>
					</button>

					<!-- Expanded details (tabs: Items / Logs) -->
					{#if runs.expandedRunId === run.id}
						<RunDetails {run} {runs} {taskId} {profileSkillLevels} {time} />
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</Card>
