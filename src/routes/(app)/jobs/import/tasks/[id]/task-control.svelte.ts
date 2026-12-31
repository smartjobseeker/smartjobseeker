/**
 * Starting and stopping the task's run, answering it when it waits for the user, and
 * following its status while it goes.
 *
 * Call it while a component sets up. It owns effects, and stops its polling when that
 * component goes.
 */
import { hasFailedSaves, hasPendingSaves, settleSaves } from '#lib/components/auto-save.svelte.ts';
import { onDestroy, onMount } from 'svelte';
import { refreshAll } from '$app/navigation';
import type { ImportTaskBlocker } from '#lib/import-tasks/readiness.ts';
import type { PageData } from './$types';
import type { TaskRuns } from './task-runs.svelte';

export function taskControl({
	searchTask,
	runs,
	blockers,
	closeBrowser
}: {
	searchTask: () => PageData['searchTask'];
	runs: TaskRuns;
	/** What still stops the task from running. */
	blockers: () => ImportTaskBlocker[];
	closeBrowser: () => void;
}) {
	let isStarting = $state(false);
	let isStopping = $state(false);
	let isSendingFeedback = $state(false);
	let feedbackSent = $state(false);
	let errorMessage = $state<string | null>(null);

	let pollInterval: ReturnType<typeof setInterval> | null = null;
	let currentRunId = $state<number | null>(null);

	// Computed states
	const isRunning = $derived(searchTask().status === 'running');
	const isBlocked = $derived(searchTask().status === 'blocked');
	const isQueued = $derived(searchTask().status === 'queued');
	const isStoppingStatus = $derived(searchTask().status === 'stopping');
	const needsIntervention = $derived(isRunning || isBlocked);
	// A browser instance only actually exists once the run is live — queued runs
	// haven't spun up Chrome yet. The page shows the browser, or a button for it, only
	// while it's live.
	const browserLive = $derived(isRunning || isBlocked || isStoppingStatus);

	async function startScrape() {
		// Prevent starting until the task is fully configured (device, credentials,
		// etc). Mirrors the server-side gate so the user gets the same reason here.
		if (blockers().length > 0) {
			errorMessage = blockers()
				.map((b) => b.detail)
				.join(' ');
			return;
		}

		isStarting = true;
		errorMessage = null;

		try {
			// The run reads what is stored, so the keywords just typed have to be.
			await settleSaves(10_000);
			if (hasPendingSaves() || hasFailedSaves()) {
				errorMessage = 'Your last change is not saved, so the import was not started. Try again.';
				return;
			}

			const response = await fetch(`/api/import-tasks/${searchTask().id}/run`, {
				method: 'POST'
			});

			const result = await response.json();

			if (!response.ok) {
				errorMessage = result.message || 'Failed to start the import';
				return;
			}

			if (result.status === 'already_queued') {
				errorMessage = 'This search is already queued';
				return;
			}

			if (result.status === 'already_running') {
				errorMessage = 'This search is already running';
				return;
			}

			// Queued successfully
			searchTask().status = 'queued';
			searchTask().status_message = 'Waiting in queue';
			currentRunId = result.runId;

			// Feature this run in the status card (items/logs auto-loaded by $effect).
			// Before the list is loaded, or the run before it shows until then.
			if (result.runId) {
				runs.feature(result.runId);
			}
			await runs.loadRuns();

			// Start polling for status updates
			startPolling();
		} catch (err) {
			errorMessage = 'Failed to start the import';
			console.error(err);
		} finally {
			isStarting = false;
		}
	}

	function startPolling() {
		if (pollInterval) return;

		pollInterval = setInterval(async () => {
			try {
				const response = await fetch(`/api/import-tasks/${searchTask().id}/run`);
				const result = await response.json();

				if (feedbackSent && result.status !== 'blocked') {
					feedbackSent = false;
				}
				searchTask().status = result.status;
				searchTask().status_message = result.statusMessage;
				searchTask().last_run = result.lastRun;
				searchTask().last_run_jobs_found = result.jobsFound;
				searchTask().auth_block_kind = result.authBlockKind;
				searchTask().auto_disabled_at = result.autoDisabledAt;
				if (result.nextScheduledRun !== undefined) {
					searchTask().next_scheduled_run = result.nextScheduledRun;
				}
				currentRunId = result.currentRunId || null;

				// Update runs list
				await runs.loadRuns();

				// Stop polling when scrape is complete (keep polling during "stopping")
				if (!['running', 'blocked', 'queued', 'stopping'].includes(result.status)) {
					stopPolling();
					closeBrowser();
					// Invalidate so overview page shows fresh status on navigation
					refreshAll();
				}
			} catch (err) {
				console.error('Failed to poll status:', err);
			}
		}, 3000);
	}

	function stopPolling() {
		if (pollInterval) {
			clearInterval(pollInterval);
			pollInterval = null;
		}
	}

	async function stopScrape() {
		// Out of the queue is nothing lost: it can be added again.
		if (
			!isQueued &&
			!confirm('Are you sure you want to stop the running import? This cannot be undone.')
		) {
			return;
		}

		isStopping = true;
		errorMessage = null;

		try {
			const response = await fetch(`/api/import-tasks/${searchTask().id}/run`, {
				method: 'DELETE'
			});

			const result = await response.json();

			if (!response.ok) {
				errorMessage = result.message || 'Failed to stop the import';
				return;
			}

			if (result.status === 'removed_from_queue' || result.status === 'cancelled') {
				// Immediate cancellation (was queued, not yet running)
				searchTask().status = 'idle';
				searchTask().status_message = 'Cancelled by user';
				stopPolling();
				closeBrowser();
				await runs.loadRuns();
				await refreshAll();
			} else if (result.status === 'cancellation_requested') {
				// Worker is still running, transition to "stopping" state
				searchTask().status = 'stopping';
				searchTask().status_message = 'Stopping...';
				// Keep polling — the worker will set the final status
				if (!pollInterval) startPolling();
				await runs.loadRuns();
			}
		} catch (err) {
			errorMessage = 'Failed to stop the import';
			console.error(err);
		} finally {
			isStopping = false;
		}
	}

	let stoppingAt = $state<number | null>(null);
	let showForceStop = $state(false);
	let forceStopTimeout: ReturnType<typeof setTimeout> | null = null;

	// Show force stop button after 10 seconds in "stopping" state
	$effect(() => {
		if (searchTask().status === 'stopping') {
			if (!stoppingAt) stoppingAt = Date.now();
			forceStopTimeout = setTimeout(() => {
				showForceStop = true;
			}, 10_000);
		} else {
			stoppingAt = null;
			showForceStop = false;
			if (forceStopTimeout) {
				clearTimeout(forceStopTimeout);
				forceStopTimeout = null;
			}
		}
		return () => {
			if (forceStopTimeout) clearTimeout(forceStopTimeout);
		};
	});

	async function forceStop() {
		errorMessage = null;
		try {
			const response = await fetch(`/api/import-tasks/${searchTask().id}/run?force=true`, {
				method: 'DELETE'
			});
			const result = await response.json();
			if (!response.ok) {
				errorMessage = result.message || 'Failed to force stop';
				return;
			}
			searchTask().status = 'idle';
			searchTask().status_message = 'Force stopped by user';
			stopPolling();
			closeBrowser();
			await runs.loadRuns();
			await refreshAll();
		} catch (err) {
			errorMessage = 'Failed to force stop';
			console.error(err);
		}
	}

	async function sendFeedback(response: 'continue' | 'skip' | 'cancel') {
		if (!currentRunId) {
			errorMessage = 'No active run to respond to';
			return;
		}

		isSendingFeedback = true;
		errorMessage = null;

		try {
			const res = await fetch(`/api/import-tasks/${searchTask().id}/runs/${currentRunId}/respond`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ response })
			});

			const result = await res.json();

			if (!res.ok) {
				errorMessage = result.message || `Failed to send ${response} response`;
				return;
			}

			// The worker ends the run, as after Stop; polling shows when it has.
			if (response === 'cancel') {
				searchTask().status = 'stopping';
				searchTask().status_message = 'Stopping...';
				closeBrowser();
				await runs.loadRuns();
			}
			// For continue/skip, keep feedbackSent=true so buttons stay disabled
			// until the status changes from "blocked" via polling
			if (response !== 'cancel') {
				feedbackSent = true;
			}
		} catch (err) {
			errorMessage = `Failed to send ${response} response`;
			console.error(err);
		} finally {
			isSendingFeedback = false;
		}
	}

	// Notice runs that start outside this page. The fast 3s poll (startPolling)
	// only runs when *this* client kicked off the run or it was already active
	// at mount. A run started elsewhere — a schedule, an auto-import trigger, or
	// a co-user/owner on a shared device — would otherwise stay invisible (the
	// Browser View button gates on `browserLive`, derived from searchTask.status)
	// until a manual refresh. Watch the status at a slow cadence and hand off to
	// the fast poll once it goes live, so the button appears on its own.
	$effect(() => {
		const watcher = setInterval(async () => {
			// Fast poll already covering an active run; nothing to detect.
			if (pollInterval) return;
			try {
				const res = await fetch(`/api/import-tasks/${searchTask().id}/run`);
				const result = await res.json();
				if (['running', 'blocked', 'queued', 'stopping'].includes(result.status)) {
					searchTask().status = result.status;
					searchTask().status_message = result.statusMessage;
					startPolling();
				}
			} catch {
				// Transient fetch failure — the next tick retries.
			}
		}, 15000);
		return () => clearInterval(watcher);
	});

	onMount(() => {
		// Load runs history
		runs.loadRuns();

		// Start polling if already running/blocked/queued/stopping
		if (needsIntervention || isQueued || isStoppingStatus) {
			startPolling();
		}
	});

	onDestroy(stopPolling);

	return {
		get errorMessage() {
			return errorMessage;
		},
		set errorMessage(value) {
			errorMessage = value;
		},
		get currentRunId() {
			return currentRunId;
		},
		set currentRunId(value) {
			currentRunId = value;
		},
		get isStarting() {
			return isStarting;
		},
		get isStopping() {
			return isStopping;
		},
		get isSendingFeedback() {
			return isSendingFeedback;
		},
		get feedbackSent() {
			return feedbackSent;
		},
		get isRunning() {
			return isRunning;
		},
		get isBlocked() {
			return isBlocked;
		},
		get isQueued() {
			return isQueued;
		},
		get isStoppingStatus() {
			return isStoppingStatus;
		},
		get browserLive() {
			return browserLive;
		},
		get showForceStop() {
			return showForceStop;
		},
		startScrape,
		stopScrape,
		forceStop,
		sendFeedback,
		startPolling,
		stopPolling
	};
}

export type TaskControl = ReturnType<typeof taskControl>;
