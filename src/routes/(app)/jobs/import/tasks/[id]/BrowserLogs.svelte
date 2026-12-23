<script lang="ts">
	// The logs of the run in the status card, over the browser view.
	import type { TimeStyle } from './run-format';
	import Spinner from '#lib/components/Spinner.svelte';
	import { resolve } from '$app/paths';
	import { formatTime as fmtTime } from '#lib/format-date.ts';
	import { getLogLevelColorOnDark } from './run-format';
	import type { TaskRuns } from './task-runs.svelte';

	let { runs, taskId, time }: { runs: TaskRuns; taskId: number; time: TimeStyle } = $props();

	const { tf, tz } = $derived(time);
	let browserLogRef = $state<HTMLElement | null>(null);

	// Auto-scroll browser popup logs to bottom
	$effect(() => {
		if (!runs.featuredRunId || !browserLogRef) return;
		const logs = runs.runLogs[runs.featuredRunId];
		if (!logs || logs.length === 0) return;
		// Access logs.length to create a reactive dependency
		void logs.length;
		requestAnimationFrame(() => {
			if (browserLogRef) {
				browserLogRef.scrollTop = browserLogRef.scrollHeight;
			}
		});
	});
</script>

<div class="absolute inset-0 z-10 flex flex-col bg-black/80 backdrop-blur-sm">
	<div
		class="flex shrink-0 items-center justify-between border-b border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5"
	>
		<div class="flex items-center gap-2">
			<select
				bind:value={runs.logLevelFilter}
				onchange={() => {
					if (runs.featuredRunId) {
						runs.runLogs[runs.featuredRunId] = [];
						runs.loadRunLogs(runs.featuredRunId);
					}
				}}
				class="rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-0.5 text-xs text-[var(--dash-text)]"
			>
				<option value="debug">Debug</option>
				<option value="info">Info</option>
				<option value="warn">Warn</option>
				<option value="error">Error</option>
			</select>
		</div>
		{#if runs.featuredRunId && runs.loadingLogs[runs.featuredRunId]}
			<Spinner size="w-3 h-3" color="var(--dash-text-muted)" />
		{/if}
	</div>
	<div bind:this={browserLogRef} class="flex-1 overflow-y-auto">
		{#if !runs.featuredRunId || !runs.runLogs[runs.featuredRunId] || runs.runLogs[runs.featuredRunId].length === 0}
			<div class="p-4 text-center text-sm text-[var(--dash-text-muted)]">
				{#if runs.featuredRunId && runs.loadingLogs[runs.featuredRunId]}
					Loading logs...
				{:else}
					No logs available
				{/if}
			</div>
		{:else}
			<div class="divide-y divide-white/10 p-2 font-mono text-xs">
				{#each runs.runLogs[runs.featuredRunId] as log (log.id)}
					<div
						class="flex flex-wrap items-start gap-x-2 rounded px-1 py-1.5 hover:bg-white/10 sm:flex-nowrap"
					>
						<span class="whitespace-nowrap text-gray-400">
							{fmtTime(log.timestamp, tf, { timezone: tz || null })}
						</span>
						<span class={`w-12 uppercase ${getLogLevelColorOnDark(log.level)}`}>
							{log.level}
						</span>
						<span class="w-full min-w-0 break-all text-gray-100 sm:w-auto sm:flex-1">
							{log.message}
						</span>
						{#if log.screenshot_path}
							<a
								href={resolve('/api/import-tasks/[id]/runs/[runId]/screenshots/[name]', {
									id: String(taskId),
									runId: String(runs.featuredRunId),
									name: String(log.screenshot_path)
								})}
								target="_blank"
								rel="noopener"
								class="flex-shrink-0"
								title="Open debug screenshot"
							>
								<img
									src="/api/import-tasks/{taskId}/runs/{runs.featuredRunId}/screenshots/{log.screenshot_path}"
									alt="screenshot"
									class="h-12 w-auto rounded border border-white/20"
									loading="lazy"
								/>
							</a>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
