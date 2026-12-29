/**
 * The runs of one import task: the list, and per run its jobs and logs, polled
 * while the run is going.
 *
 * Call it while a component sets up. It owns effects, and stops its polling when
 * that component goes.
 */
import { onDestroy } from 'svelte';
import { logsNotIn, runToFeature, type LogEntry, type Run, type RunItemsData } from './run-format';

export function taskRuns(taskId: () => number) {
	let runs = $state<Run[]>([]);
	let copiedRunId = $state<number | null>(null);
	let expandedRunId = $state<number | null>(null);
	let expandedItemId = $state<number | null>(null);
	const runLogs = $state<Record<number, LogEntry[]>>({});
	const runItems = $state<Record<number, RunItemsData>>({});
	const loadingLogs = $state<Record<number, boolean>>({});
	const loadingItems = $state<Record<number, boolean>>({});
	const logPollIntervals = $state<Record<number, ReturnType<typeof setInterval>>>({});
	const itemPollIntervals = $state<Record<number, ReturnType<typeof setInterval>>>({});
	const runTabView = $state<Record<number, 'jobs' | 'logs'>>({}); // Tab view per run

	// Featured run = shown in the status card instead of history.
	// Stays there for the lifetime of this page session (even after completing).
	// On page load, we pick the currently active run (if any), or fall back to the
	// most recent run. Once set, it sticks, until a run that was started elsewhere
	// (the schedule, a co-user) goes live: the status above is that run's by then.
	let featuredRunId = $state<number | null>(null);
	$effect(() => {
		const next = runToFeature(runs, featuredRunId);
		if (next !== featuredRunId) featuredRunId = next;
	});
	const featuredRun = $derived(
		featuredRunId !== null ? (runs.find((r) => r.id === featuredRunId) ?? null) : null
	);
	const historyRuns = $derived(runs.filter((r) => r.id !== featuredRunId));
	let logLevelFilter = $state<'debug' | 'info' | 'warn' | 'error'>('info');

	// Log auto-scroll: track container refs and whether user has scrolled up
	const logContainerRefs = $state<Record<number, HTMLElement | null>>({});
	const logAutoScroll = $state<Record<number, boolean>>({});

	async function loadRuns() {
		try {
			const response = await fetch(`/api/import-tasks/${taskId()}/runs?limit=10`);
			if (response.ok) {
				const data = await response.json();
				// Spread each run object to ensure Svelte 5 reactivity detects changes
				// This forces re-render even when only nested properties change
				runs = data.runs.map((run: Run) => ({ ...run }));
			}
		} catch (err) {
			console.error('Failed to load runs:', err);
		}
	}

	async function loadRunLogs(runId: number) {
		if (loadingLogs[runId]) return;
		loadingLogs[runId] = true;

		try {
			const response = await fetch(
				`/api/import-tasks/${taskId()}/runs/${runId}/logs?level=${logLevelFilter}`
			);
			if (response.ok) {
				const data = await response.json();
				// Merge with any logs that polling may have added concurrently
				const existing = runLogs[runId] || [];
				if (existing.length === 0) {
					runLogs[runId] = data.logs;
				} else {
					const newLogs = logsNotIn(existing, data.logs);
					if (newLogs.length > 0) {
						runLogs[runId] = [...existing, ...newLogs];
					}
				}
				scrollLogToBottom(runId);
			}
		} catch (err) {
			console.error('Failed to load logs:', err);
		} finally {
			loadingLogs[runId] = false;
		}
	}

	async function loadRunItems(runId: number) {
		if (loadingItems[runId]) return;
		loadingItems[runId] = true;

		try {
			const response = await fetch(`/api/import-tasks/${taskId()}/runs/${runId}/items`);
			if (response.ok) {
				const data = await response.json();
				runItems[runId] = data;
			} else {
				console.error('Failed to load items:', response.status, await response.text());
			}
		} catch (err) {
			console.error('Failed to load items:', err);
		} finally {
			loadingItems[runId] = false;
		}
	}

	function startItemPolling(runId: number) {
		if (itemPollIntervals[runId]) return;

		itemPollIntervals[runId] = setInterval(async () => {
			await loadRunItems(runId);

			// Stop polling if run is complete
			const run = runs.find((r) => r.id === runId);
			if (run && !['running', 'blocked', 'queued'].includes(run.status)) {
				stopItemPolling(runId);
			}
		}, 2000);
	}

	function stopItemPolling(runId: number) {
		if (itemPollIntervals[runId]) {
			clearInterval(itemPollIntervals[runId]);
			delete itemPollIntervals[runId];
		}
	}

	function toggleItemExpanded(itemId: number) {
		expandedItemId = expandedItemId === itemId ? null : itemId;
	}

	async function copyRunId(runId: number) {
		try {
			await navigator.clipboard.writeText(String(runId));
			copiedRunId = runId;
			setTimeout(() => {
				copiedRunId = null;
			}, 2000);
		} catch {
			// Fallback: ignore
		}
	}

	function toggleRunExpanded(runId: number) {
		if (expandedRunId === runId) {
			expandedRunId = null;
			// Stop polling logs and items for this run
			stopItemPolling(runId);
			if (logPollIntervals[runId]) {
				clearInterval(logPollIntervals[runId]);
				delete logPollIntervals[runId];
			}
		} else {
			expandedRunId = runId;
			runTabView[runId] = runTabView[runId] || 'jobs'; // Default to jobs tab
			loadRunLogs(runId);
			loadRunItems(runId);

			// Start polling if run is active
			const run = runs.find((r) => r.id === runId);
			if (
				run &&
				(run.status === 'running' || run.status === 'blocked' || run.status === 'queued')
			) {
				startLogPolling(runId);
				startItemPolling(runId);
			}
		}
	}

	function handleLogScroll(runId: number, event: Event) {
		const el = event.target as HTMLElement;
		// Consider "at bottom" if within 20px of the bottom
		const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 20;
		logAutoScroll[runId] = atBottom;
	}

	function scrollLogToBottom(runId: number) {
		// Default to auto-scroll if not explicitly set
		if (logAutoScroll[runId] === false) return;
		// Use tick to wait for DOM update
		requestAnimationFrame(() => {
			const el = logContainerRefs[runId];
			if (el) {
				el.scrollTop = el.scrollHeight;
			}
		});
	}

	function scrollJobsToProcessing(runId: number) {
		requestAnimationFrame(() => {
			const container = document.querySelector(
				`[data-jobs-container="${runId}"]`
			) as HTMLElement | null;
			if (!container) return;
			const processingEl = container.querySelector(
				'[data-item-status="processing"]'
			) as HTMLElement | null;
			if (processingEl) {
				container.scrollTop =
					processingEl.offsetTop -
					container.offsetTop -
					container.clientHeight / 2 +
					processingEl.clientHeight / 2;
			}
		});
	}

	function startLogPolling(runId: number) {
		if (logPollIntervals[runId]) return;

		logPollIntervals[runId] = setInterval(async () => {
			const existingLogs = runLogs[runId] || [];
			const lastTimestamp =
				existingLogs.length > 0 ? existingLogs[existingLogs.length - 1].timestamp : null;

			try {
				let url = `/api/import-tasks/${taskId()}/runs/${runId}/logs?level=${logLevelFilter}`;
				if (lastTimestamp) {
					url += `&after=${encodeURIComponent(lastTimestamp)}`;
				}

				const response = await fetch(url);
				if (response.ok) {
					const data = await response.json();
					if (data.logs.length > 0) {
						// Deduplicate by log id to prevent Svelte keyed each errors
						const newLogs = logsNotIn(existingLogs, data.logs);
						if (newLogs.length > 0) {
							runLogs[runId] = [...existingLogs, ...newLogs];
							scrollLogToBottom(runId);
						}
					}

					// Stop polling if run is complete
					if (!['running', 'blocked', 'queued'].includes(data.runStatus)) {
						if (logPollIntervals[runId]) {
							clearInterval(logPollIntervals[runId]);
							delete logPollIntervals[runId];
						}
					}
				}
			} catch (err) {
				console.error('Failed to poll logs:', err);
			}
		}, 2000);
	}

	// Auto-load items/logs for the featured run shown in the status card
	$effect(() => {
		const run = featuredRun;
		if (!run) return;
		// Load items and logs if not already loaded
		if (!runItems[run.id] && !loadingItems[run.id]) loadRunItems(run.id);
		if (!runLogs[run.id] && !loadingLogs[run.id]) loadRunLogs(run.id);
		// Only while it can still change. A finished run stops its own polling, which
		// runs this again: started whatever the status, it never ended.
		if (!['running', 'blocked', 'queued'].includes(run.status)) return;
		startItemPolling(run.id);
		startLogPolling(run.id);
	});

	/** Forget the previous task's runs, when the page moves to another task. */
	function reset() {
		runs = [];
		expandedRunId = null;
		featuredRunId = null;
	}

	/** Show a run that was just started in the status card, on its jobs. */
	function feature(runId: number) {
		featuredRunId = runId;
		runTabView[runId] = 'jobs';
	}

	onDestroy(() => {
		Object.values(logPollIntervals).forEach((interval) => clearInterval(interval));
		Object.values(itemPollIntervals).forEach((interval) => clearInterval(interval));
	});

	return {
		get featuredRun() {
			return featuredRun;
		},
		get featuredRunId() {
			return featuredRunId;
		},
		get historyRuns() {
			return historyRuns;
		},
		get expandedRunId() {
			return expandedRunId;
		},
		get expandedItemId() {
			return expandedItemId;
		},
		get copiedRunId() {
			return copiedRunId;
		},
		get logLevelFilter() {
			return logLevelFilter;
		},
		set logLevelFilter(level) {
			logLevelFilter = level;
		},
		runLogs,
		runItems,
		loadingLogs,
		loadingItems,
		runTabView,
		logContainerRefs,
		logAutoScroll,
		loadRuns,
		loadRunLogs,
		toggleItemExpanded,
		copyRunId,
		toggleRunExpanded,
		handleLogScroll,
		scrollLogToBottom,
		scrollJobsToProcessing,
		reset,
		feature
	};
}

export type TaskRuns = ReturnType<typeof taskRuns>;
