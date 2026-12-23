<script lang="ts">
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import Card from '../../../../components/Card.svelte';
	import ImportTaskBlockerList from '../../components/ImportTaskBlockerList.svelte';
	import AuthBlockNotice from '../../components/AuthBlockNotice.svelte';
	import { computeImportTaskBlockers } from '#lib/import-tasks/readiness.ts';
	import Spinner from '#lib/components/Spinner.svelte';
	import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import PlatformLogo from '#lib/components/PlatformLogo.svelte';
	import SearchTaskFields from '../../../components/SearchTaskFields.svelte';
	import SourceEditor from '../../components/SourceEditor.svelte';
	import TaskWhereEditor from '../../components/TaskWhereEditor.svelte';
	import FilterEditor from '../../components/FilterEditor.svelte';
	import { searchTaskDisplayName } from '#lib/format.ts';
	import { page } from '$app/state';
	import type { TimeFormat } from '#lib/format-date.ts';
	import BrowserView from './BrowserView.svelte';
	import RunDetails from './RunDetails.svelte';
	import RunHistory from './RunHistory.svelte';
	import TaskSchedule from './TaskSchedule.svelte';
	import TaskSettings from './TaskSettings.svelte';
	import TaskStatus from './TaskStatus.svelte';
	import { taskRuns } from './task-runs.svelte';
	import {
		faArrowLeft,
		faCheck,
		faCopy,
		faDesktop,
		faExclamationTriangle,
		faExternalLinkAlt,
		faEye,
		faEyeSlash,
		faForward,
		faPencil,
		faPlay,
		faStop
	} from '@fortawesome/free-solid-svg-icons';

	let { data }: { data: PageData } = $props();

	/**
	 * The task as this page shows it. Polling and the run controls write status
	 * into it ahead of the next load, so it is deep `$state`, built inside a
	 * function because a bare `$derived` would hand back the plain object and
	 * those writes would stop rendering.
	 *
	 * Rebuilt when the page moves to another task: a notification links straight
	 * to one on this same route, and SvelteKit keeps the component and swaps
	 * `data` under it. A copy taken once at mount went on driving the previous
	 * task (its runs, its Start and Stop, its note) under the new task's URL.
	 *
	 * Keyed on the id rather than on `data`, so a reload of the same task (the
	 * `refreshAll` after a run ends) keeps this object: the editors below
	 * reset from it, and would wipe what is being typed into them.
	 */
	function taskState(task: PageData['searchTask']) {
		const live = $state(task);
		return live;
	}
	let taskId = $derived(data.searchTask.id);
	let searchTask = $derived.by(() => {
		void taskId;
		return untrack(() => taskState(data.searchTask));
	});
	const profileSkillLevels = $derived(data.profileSkillLevels);

	// Header note — auto-saved with an undo window, matching the fields in
	// <SearchTaskFields> further down the page. `isEditingNote` only controls
	// whether the input is shown; it no longer gates the save.
	let isEditingNote = $state(false);
	// Seeded once per task: the reset effect below re-seeds both on a move to
	// another one.
	const initialNote = untrack(() => searchTask.note ?? null);
	let editNoteInput = $state(initialNote ?? '');
	const noteField = autoSaveField<string | null>({
		armOnInteraction: true,
		initial: initialNote,
		save: async (v) => {
			const res = await fetch(`/api/import-tasks/${searchTask.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ note: v ?? '' })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body.message || body.error || `Save failed (${res.status})`);
			}
		},
		onSaved: (v) => {
			searchTask.note = v;
			editNoteInput = v ?? '';
		},
		equal: (a, b) => (a ?? '') === (b ?? ''),
		debounceMs: 700
	});
	$effect(() => {
		noteField.set(editNoteInput.trim() || null);
	});

	// Collapse back to the display view. Flushes first so a change still inside
	// the debounce window goes out rather than waiting on a hidden timer.
	function closeNoteEditor() {
		noteField.flush();
		isEditingNote = false;
	}

	// Desktop scraper connection status
	// - preferredDevice drives the banner and the start-scrape gate (the device
	//   that would be used by default; own first, then shared).
	// - connectedDeviceIds powers the per-device "connected" markers in the
	//   device picker, covering both own and shared devices.
	interface PreferredDevice {
		apiKeyId: number;
		apiKeyName: string;
		connectedAt: string;
		lastHeartbeat: string;
		clientVersion: string;
		isShared: boolean;
		ownerLabel: string | null;
	}
	let preferredDevice = $state<PreferredDevice | null>(null);
	let connectedDeviceIds = $state<number[]>([]);
	let desktopStatusChecked = $state(false);
	let desktopConnected = $derived(preferredDevice !== null);

	async function checkDesktopStatus() {
		const sharedKeyIds = data.apiKeyDevices.filter((d) => d.shared).map((d) => d.apiKeyId);
		try {
			// When the task has a configured device, ask the API about *that*
			// device's status so the widgets reflect what will actually run —
			// not the user's auto-pick fallback.
			const preferredUrl = searchTask.sjsbrowser_api_key
				? `/api/tunnel/status/preferred?apiKeyId=${searchTask.sjsbrowser_api_key}`
				: `/api/tunnel/status/preferred`;
			const [preferredRes, profileRes, sharedResults] = await Promise.all([
				fetch(preferredUrl),
				fetch(`/api/tunnel/status`),
				Promise.all(
					sharedKeyIds.map(async (apiKeyId) => {
						try {
							const res = await fetch(`/api/tunnel/status?apiKeyId=${apiKeyId}`);
							if (!res.ok) return null;
							const body = await res.json();
							return (body.devices ?? []).length > 0 ? apiKeyId : null;
						} catch {
							return null;
						}
					})
				)
			]);
			preferredDevice = (await preferredRes.json()).device ?? null;
			const profileStatus = await profileRes.json();
			const ownIds: number[] = (profileStatus.devices ?? []).map(
				(d: { apiKeyId: number }) => d.apiKeyId
			);
			connectedDeviceIds = [...ownIds, ...sharedResults.filter((id): id is number => id !== null)];
		} catch {
			preferredDevice = null;
			connectedDeviceIds = [];
		} finally {
			desktopStatusChecked = true;
		}
	}

	// Merge API key devices with live connection status
	let devices = $derived(
		data.apiKeyDevices.map((d) => ({
			...d,
			connected: connectedDeviceIds.includes(d.apiKeyId)
		}))
	);

	let isStarting = $state(false);
	let isStopping = $state(false);
	let isOpeningBrowser = $state(false);
	let openBrowserMessage = $state<string | null>(null);
	let isSendingFeedback = $state(false);
	let feedbackSent = $state(false);
	let errorMessage = $state<string | null>(null);
	let showBrowser = $state(false);

	let pollInterval: ReturnType<typeof setInterval> | null = null;
	let currentRunId = $state<number | null>(null);

	const runs = taskRuns(() => searchTask.id);
	let browserView = $state<ReturnType<typeof BrowserView>>();

	// Reset all page state when navigating between different search tasks. The
	// task itself follows `data` (see `searchTask`); this is everything else.
	let currentSearchTaskId = untrack(() => data.searchTask.id);
	$effect(() => {
		if (data.searchTask.id === currentSearchTaskId) return;
		currentSearchTaskId = data.searchTask.id;
		// Reset note input
		isEditingNote = false;
		editNoteInput = data.searchTask.note ?? '';
		noteField.reset(data.searchTask.note ?? null);
		// Reset transient input state
		browserView?.resetInput();
		errorMessage = null;

		showBrowser = false;
		currentRunId = null;
		runs.reset();
		// Reload runs for the new search task
		runs.loadRuns();
		// Restart polling if needed
		stopPolling();
		if (['running', 'blocked', 'queued', 'stopping'].includes(data.searchTask.status ?? '')) {
			startPolling();
		}
	});

	// Computed states
	let isRunning = $derived(searchTask.status === 'running');
	let isBlocked = $derived(searchTask.status === 'blocked');
	let isQueued = $derived(searchTask.status === 'queued');
	let isStoppingStatus = $derived(searchTask.status === 'stopping');
	let needsIntervention = $derived(isRunning || isBlocked);
	// A browser instance only actually exists once the run is live — queued runs
	// haven't spun up Chrome yet. While it's live, offer "Browser View" (watch /
	// intervene); otherwise offer "Open Browser" (manual no-scrape launch).
	let browserLive = $derived(isRunning || isBlocked || isStoppingStatus);

	let hasOtherRunning = $derived(data.hasOtherRunning);
	let isMagicLink = $derived(isBlocked && searchTask.status_message?.includes('login link'));
	let isVerification = $derived(
		isBlocked &&
			(searchTask.status_message?.includes('verification') ||
				searchTask.status_message?.includes('login link'))
	);
	let verificationEmailAddress = $derived(data.verificationEmailAddress);
	let copiedVerifyEmail = $state(false);

	function copyVerificationEmail() {
		if (!verificationEmailAddress) return;
		navigator.clipboard.writeText(verificationEmailAddress);
		copiedVerifyEmail = true;
		setTimeout(() => (copiedVerifyEmail = false), 2000);
	}

	// A feed platform's run queries the ATS corpus on the worker: there is no
	// browser to watch, open or connect (planning/ATS-FEEDS.md).
	let isFeed = $derived(searchTask.job_platform?.fetch_mode === 'feed');
	// Tunnel mode: uses desktop app browser (no VNC, no live URL by default)
	let isTunnelMode = $derived(
		!isFeed &&
			(searchTask.browser_provider === 'tunnel' ||
				(!searchTask.browser_provider && data.browserProvider === 'tunnel'))
	);
	// Unmet requirements that stop this task from running (needs a connected
	// device, login credentials, etc). Same computation the run endpoint enforces
	// and the overview list shows, so the banner never disagrees with the gate.
	// Device status is optimistic until the live check resolves, so the device
	// blocker doesn't flash before we actually know.
	let blockers = $derived(
		computeImportTaskBlockers({
			platformId: searchTask.platform_id,
			platformName: searchTask.job_platform?.name ?? null,
			taskSearchUrl: searchTask.search_url ?? null,
			platformSearchPageUrl: searchTask.job_platform?.search_page_url ?? null,
			platformUrl: searchTask.job_platform?.url ?? null,
			platformLoginPageUrl: searchTask.job_platform?.login_page_url ?? null,
			browserProvider: searchTask.browser_provider ?? null,
			serverBrowserProvider: data.browserProvider,
			deviceConnected: !isTunnelMode ? true : desktopStatusChecked ? desktopConnected : true,
			fetchMode: searchTask.job_platform?.fetch_mode ?? null,
			platformStatus: searchTask.job_platform?.status ?? null
		})
	);

	// The local browser is watched over the container's VNC (proxied at /vnc/);
	// a tunnel run has its own screenshot / VNC views below, and a feed run has
	// no browser.
	let localVncUrl = $derived(isFeed || isTunnelMode ? null : '/vnc/websockify');

	const time = $derived({
		tf: (page.data as { timeFormat: TimeFormat }).timeFormat,
		tz: (page.data as { userTimezone: string | null }).userTimezone || undefined
	});

	async function startScrape() {
		// Prevent starting until the task is fully configured (device, credentials,
		// etc). Mirrors the server-side gate so the user gets the same reason here.
		if (blockers.length > 0) {
			errorMessage = blockers.map((b) => b.detail).join(' ');
			return;
		}

		isStarting = true;
		errorMessage = null;

		try {
			const response = await fetch(`/api/import-tasks/${searchTask.id}/run`, {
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
			searchTask.status = 'queued';
			searchTask.status_message = 'Waiting in queue';
			currentRunId = result.runId;

			// Reload runs to show the new one
			await runs.loadRuns();

			// Feature this run in the status card (items/logs auto-loaded by $effect)
			if (result.runId) {
				runs.feature(result.runId);
			}

			// Start polling for status updates
			startPolling();
		} catch (err) {
			errorMessage = 'Failed to start the import';
			console.error(err);
		} finally {
			isStarting = false;
		}
	}

	// Manual-browser entrypoint: open a tab on the user's NAS Chrome at the
	// platform URL without queueing a scrape. The same Chrome that scrapes
	// owns the cookie jar, so changes the user makes (display language,
	// dismissing banners, manual logins) persist into the next scrape. Auto-
	// opens the VNC browser view so the user lands on an interactive
	// session immediately.
	async function openBrowser(url?: string) {
		if (isTunnelMode && !desktopConnected) {
			openBrowserMessage =
				'No device is connected. Connect the desktop app or self-hosted tunnel first.';
			return;
		}

		isOpeningBrowser = true;
		openBrowserMessage = null;
		try {
			const res = await fetch(`/api/import-tasks/${searchTask.id}/open-browser`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				// The endpoint defaults to the platform's search page; the
				// sign-in button overrides it so the user lands on the login
				// form rather than on a job list that will bounce them to it.
				body: JSON.stringify(url ? { url } : {})
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				openBrowserMessage = data.message || data.error || 'Failed to open browser';
				return;
			}
			// Surface the browser panel and switch to VNC so the user can
			// interact with the new tab without a second click.
			showBrowser = true;
			browserView?.setViewMode('vnc');
		} catch (err) {
			console.error(err);
			openBrowserMessage = 'Failed to open browser';
		} finally {
			isOpeningBrowser = false;
		}
	}

	// "Sign in now" from the sign-in section. Same Chrome as the scrape, so the
	// session created here is the one the next run finds already signed in.
	const signInPageUrl = $derived(searchTask?.job_platform?.login_page_url ?? null);
	const canSignInNow = $derived(isTunnelMode && desktopConnected && !!signInPageUrl);
	function signInNow() {
		if (!signInPageUrl) return;
		openBrowser(signInPageUrl);
	}

	function startPolling() {
		if (pollInterval) return;

		pollInterval = setInterval(async () => {
			try {
				const response = await fetch(`/api/import-tasks/${searchTask.id}/run`);
				const result = await response.json();

				if (feedbackSent && result.status !== 'blocked') {
					feedbackSent = false;
				}
				searchTask.status = result.status;
				searchTask.status_message = result.statusMessage;
				searchTask.last_run = result.lastRun;
				searchTask.last_run_jobs_found = result.jobsFound;
				if (result.nextScheduledRun !== undefined) {
					searchTask.next_scheduled_run = result.nextScheduledRun;
				}
				currentRunId = result.currentRunId || null;

				// Update runs list
				await runs.loadRuns();

				// Stop polling when scrape is complete (keep polling during "stopping")
				if (!['running', 'blocked', 'queued', 'stopping'].includes(result.status)) {
					stopPolling();
					showBrowser = false;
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
		if (!confirm('Are you sure you want to stop the running import? This cannot be undone.')) {
			return;
		}

		isStopping = true;
		errorMessage = null;

		try {
			const response = await fetch(`/api/import-tasks/${searchTask.id}/run`, {
				method: 'DELETE'
			});

			const result = await response.json();

			if (!response.ok) {
				errorMessage = result.message || 'Failed to stop the import';
				return;
			}

			if (result.status === 'removed_from_queue' || result.status === 'cancelled') {
				// Immediate cancellation (was queued, not yet running)
				searchTask.status = 'idle';
				searchTask.status_message = 'Cancelled by user';
				stopPolling();
				showBrowser = false;
				await runs.loadRuns();
				await refreshAll();
			} else if (result.status === 'cancellation_requested') {
				// Worker is still running, transition to "stopping" state
				searchTask.status = 'stopping';
				searchTask.status_message = 'Stopping...';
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
		if (searchTask.status === 'stopping') {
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
			const response = await fetch(`/api/import-tasks/${searchTask.id}/run?force=true`, {
				method: 'DELETE'
			});
			const result = await response.json();
			if (!response.ok) {
				errorMessage = result.message || 'Failed to force stop';
				return;
			}
			searchTask.status = 'idle';
			searchTask.status_message = 'Force stopped by user';
			stopPolling();
			showBrowser = false;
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
			const res = await fetch(`/api/import-tasks/${searchTask.id}/runs/${currentRunId}/respond`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ response })
			});

			const result = await res.json();

			if (!res.ok) {
				errorMessage = result.message || `Failed to send ${response} response`;
				return;
			}

			// If cancelled, update UI immediately
			if (response === 'cancel') {
				searchTask.status = 'cancelled';
				searchTask.status_message = 'Cancelled by user';
				stopPolling();
				showBrowser = false;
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

	let desktopPollInterval: ReturnType<typeof setInterval> | null = null;

	// Poll desktop connection status unconditionally — the user wants to see
	// whether their device is online regardless of which browser-control mode
	// the task is set to, so they can switch modes informed. Tunnel-mode gating
	// happens in the consumers (start-button enable, browser-view widgets).
	// Re-runs when the configured device changes so the widget refreshes
	// immediately on a device switch instead of waiting for the next poll.
	$effect(() => {
		void searchTask.sjsbrowser_api_key;
		checkDesktopStatus();
		if (!desktopPollInterval) {
			desktopPollInterval = setInterval(checkDesktopStatus, 15000);
		}
		return () => {
			if (desktopPollInterval) {
				clearInterval(desktopPollInterval);
				desktopPollInterval = null;
			}
		};
	});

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
				const res = await fetch(`/api/import-tasks/${searchTask.id}/run`);
				const result = await res.json();
				if (['running', 'blocked', 'queued', 'stopping'].includes(result.status)) {
					searchTask.status = result.status;
					searchTask.status_message = result.statusMessage;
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

	const intervention = $derived({
		isMagicLink,
		isVerification,
		verificationEmailAddress,
		copiedVerifyEmail,
		copyVerificationEmail,
		isSendingFeedback,
		feedbackSent,
		sendFeedback
	});
</script>

<svelte:head>
	<title>
		{searchTaskDisplayName(searchTask.job_platform?.name, searchTask.note)} - Import Tasks - Smart Job
		Seeker
	</title>
</svelte:head>

<div class="space-y-6" use:armOn={noteField.arm}>
	<!-- Header -->
	<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
		<a
			href={resolve('jobs/import/tasks')}
			class="flex shrink-0 items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Import Tasks</span>
		</a>
		<span class="hidden text-lg text-[var(--dash-text-muted)] sm:inline">·</span>
		<div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
			<div class="flex shrink-0 items-center gap-3">
				{#if searchTask.job_platform}
					<PlatformLogo platformId={searchTask.job_platform.id} size="w-5 h-5" />
					<span class="text-lg font-medium text-[var(--dash-text)]">
						{searchTask.job_platform.name}
					</span>
				{/if}
				{#if !isEditingNote && !searchTask.note}
					<button
						onclick={() => {
							isEditingNote = true;
						}}
						class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						title="Add note"
					>
						<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
					</button>
				{/if}
			</div>
			{#if isEditingNote}
				<span class="hidden text-lg text-[var(--dash-text-secondary)] sm:inline">—</span>
				<div class="flex min-w-0 flex-1 items-center gap-2">
					<input
						type="text"
						bind:value={editNoteInput}
						onblur={noteField.flush}
						autocomplete="off"
						placeholder="e.g., Remote only, senior roles"
						class="min-w-0 flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-base text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === 'Escape') closeNoteEditor();
						}}
					/>
					<AutoSaveIndicator field={noteField} />
					<button
						onclick={closeNoteEditor}
						class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						title="Done"
						aria-label="Done editing note"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" />
					</button>
				</div>
			{:else if searchTask.note}
				<div class="flex min-w-0 items-center gap-2">
					<span class="hidden text-lg text-[var(--dash-text-secondary)] sm:inline">—</span>
					<span class="truncate text-lg text-[var(--dash-text-secondary)]">{searchTask.note}</span>
					<button
						onclick={() => {
							isEditingNote = true;
						}}
						class="shrink-0 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						title="Edit note"
					>
						<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
					</button>
				</div>
			{/if}
		</div>
	</div>

	<!-- Setup-needed banner: the task can't run until these are resolved. -->
	{#if blockers.length > 0}
		<Card padding="lg">
			<div class="flex items-start gap-3">
				<div
					class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dash-warning-light)]"
				>
					<FontAwesomeIcon
						icon={faExclamationTriangle}
						class="h-4 w-4 text-[var(--dash-warning)]"
					/>
				</div>
				<div class="min-w-0 space-y-2">
					<div>
						<p class="font-medium text-[var(--dash-text)]">Finish setup to run this import</p>
						<p class="text-sm text-[var(--dash-text-secondary)]">
							Complete the {blockers.length === 1 ? 'step' : 'steps'} below before starting:
						</p>
					</div>
					<ImportTaskBlockerList {blockers} />
				</div>
			</div>
		</Card>
	{/if}

	<!-- Scrape Status -->
	<Card padding="lg">
		<div class="space-y-3">
			{#if errorMessage}
				<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
					<p class="text-sm text-[var(--dash-error)]">{errorMessage}</p>
				</div>
			{/if}

			<TaskStatus {searchTask} {time} {intervention} {showForceStop} {forceStop} />

			{#if searchTask.auth_block_kind}
				<!-- The status line above says "Failed — Platform login failed"; this
				     says what to do about it, which is the part nobody can work out
				     from the error. -->
				<AuthBlockNotice
					kind={searchTask.auth_block_kind}
					disabled={!!searchTask.auto_disabled_at}
					platform={searchTask.job_platform?.name ?? 'the platform'}
					taskLabel={searchTask.note?.trim() || searchTask.search_term?.trim() || null}
				/>
			{/if}

			<TaskSchedule {searchTask} userTimezone={data.userTimezone} {time} />

			{#if isTunnelMode && desktopStatusChecked}
				<div
					class="flex items-center gap-2 text-xs {isTunnelMode && !desktopConnected
						? 'text-amber-600'
						: 'text-[var(--dash-text-secondary)]'}"
				>
					<FontAwesomeIcon
						icon={faDesktop}
						class="h-3 w-3 {desktopConnected ? 'text-green-500' : ''}"
					/>
					{#if preferredDevice}
						{preferredDevice.apiKeyName}
						{#if preferredDevice.isShared && preferredDevice.ownerLabel}
							<span class="text-[var(--dash-text-muted)]">
								(shared by {preferredDevice.ownerLabel})
							</span>
						{/if}
					{:else}
						No device connected — <a
							href={resolve('jobs/import/devices')}
							class="underline hover:text-amber-700"
						>
							Setup guide
						</a>
					{/if}
				</div>
			{/if}

			<div class="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
				{#if searchTask.status === 'blocked'}
					<button
						onclick={() => sendFeedback('continue')}
						disabled={isSendingFeedback || feedbackSent}
						class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-success)] px-4 py-2 text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
					>
						{#if isSendingFeedback || feedbackSent}
							<Spinner size="w-4 h-4" />
						{:else}
							<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
						{/if}
						<span>{feedbackSent ? 'Resuming...' : 'Continue'}</span>
					</button>
					<button
						onclick={() => sendFeedback('skip')}
						disabled={isSendingFeedback || feedbackSent}
						class="flex items-center justify-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
						title="Skip current action and move to next"
					>
						<FontAwesomeIcon icon={faForward} class="h-4 w-4" />
						<span>Skip</span>
					</button>
				{/if}

				{#if isRunning || isBlocked || isQueued || isStoppingStatus}
					<button
						onclick={stopScrape}
						disabled={isStopping || isStoppingStatus}
						class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-error)] px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
					>
						{#if isStopping || isStoppingStatus}
							<Spinner size="w-4 h-4" />
							<span>Stopping...</span>
						{:else}
							<FontAwesomeIcon icon={faStop} class="h-4 w-4" />
							<span>Stop</span>
						{/if}
					</button>
				{:else}
					<button
						onclick={startScrape}
						disabled={isStarting || blockers.length > 0}
						class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
					>
						{#if isStarting}
							<Spinner size="w-4 h-4" />
							<span>{hasOtherRunning ? 'Enqueuing...' : 'Starting...'}</span>
						{:else}
							<FontAwesomeIcon icon={faPlay} class="h-4 w-4" />
							<span>{hasOtherRunning ? 'Enqueue' : 'Start'}</span>
						{/if}
					</button>
				{/if}

				{#if isTunnelMode && !browserLive}
					<button
						onclick={() => openBrowser()}
						disabled={isOpeningBrowser || (!searchTask.platform_id && !searchTask.search_url)}
						class="flex items-center justify-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
						title="Open the platform in your device's browser without starting an import"
					>
						{#if isOpeningBrowser}
							<Spinner size="w-4 h-4" />
							<span class="text-sm">Opening...</span>
						{:else}
							<FontAwesomeIcon icon={faExternalLinkAlt} class="h-4 w-4" />
							<span class="text-sm">Open Browser</span>
						{/if}
					</button>
				{/if}

				{#if !isTunnelMode || browserLive}
					<button
						onclick={() => (showBrowser = !showBrowser)}
						class="flex items-center justify-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)] sm:justify-start"
						title="{showBrowser ? 'Hide' : 'Show'} browser view"
					>
						<FontAwesomeIcon icon={showBrowser ? faEyeSlash : faEye} class="h-4 w-4" />
						<span class="text-sm">Browser View</span>
					</button>
				{/if}
			</div>

			{#if openBrowserMessage}
				<p class="text-sm text-[var(--dash-warning)]">{openBrowserMessage}</p>
			{/if}

			<!-- Active run details (jobs/logs) shown inline in status card -->
			{#if runs.featuredRun}
				<div class="flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
					<span>Run</span>
					<span class="font-mono">#{runs.featuredRun.id}</span>
					<button
						type="button"
						onclick={() => runs.copyRunId(runs.featuredRun!.id)}
						class="cursor-pointer p-0.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
						aria-label="Copy run ID"
					>
						<FontAwesomeIcon
							icon={runs.copiedRunId === runs.featuredRun.id ? faCheck : faCopy}
							class="h-3 w-3 {runs.copiedRunId === runs.featuredRun.id ? 'text-green-600' : ''}"
						/>
					</button>
					{#if runs.copiedRunId === runs.featuredRun.id}
						<span class="text-green-600">Copied!</span>
					{/if}
				</div>
				<RunDetails
					run={runs.featuredRun}
					{runs}
					taskId={searchTask.id}
					{profileSkillLevels}
					{time}
					standalone
				/>
			{/if}

			<!-- Missing config warning: task needs either a platform (scraper
           drives the search form at runtime) or a legacy direct search_url. -->
			{#if !searchTask.platform_id && !searchTask.search_url}
				<p class="text-sm text-[var(--dash-warning)]">
					No platform selected. Please select a platform to start importing.
				</p>
			{/if}
		</div>
	</Card>

	<!-- Search source: preset picker that owns search_url + search_term -->
	<Card padding="lg">
		{#key data.searchTask.id}
			<!-- Two short fields (Jobs URL display + Search keywords input) share
           the row on wide screens; the wider Filter preferences block sits
           full-width below. -->
			{@const jobsUrl = searchTask.search_url || searchTask.job_platform?.search_page_url || null}
			<div class="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
				<!-- Read-only display of the URL the scraper will open. Per-task
             `search_url` (legacy flow) takes precedence over the platform's
             `search_page_url` (form-fill flow); both are platform-level
             config edited in admin, not here. -->
				<div>
					<h3 class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">Jobs URL</h3>
					{#if jobsUrl}
						<ExternalLink
							href={jobsUrl}
							target="_blank"
							rel="noopener"
							class="inline-flex items-center gap-1 text-sm break-all text-[var(--dash-primary)] hover:underline"
						>
							{jobsUrl}
							<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3 flex-shrink-0" />
						</ExternalLink>
					{:else}
						<p class="text-sm text-[var(--dash-text-muted)]">Not set</p>
					{/if}
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						Page the import opens to find jobs.
					</p>
				</div>

				<SourceEditor
					taskId={searchTask.id}
					initial={{
						platform_id: searchTask.platform_id ?? null,
						search_term: searchTask.search_term ?? null,
						search_filters: (searchTask.search_filters as Record<string, string | string[]>) ?? {}
					}}
					onSaved={(saved) => {
						searchTask.platform_id = saved.platform_id;
						searchTask.search_term = saved.search_term;
						searchTask.search_filters = saved.search_filters;
					}}
				/>

				<!-- A browser task's location goes into the site's search form, which
				     the scraper drives only with no Jobs URL of the task's own. -->
				{#if isFeed || (searchTask.job_platform?.search_page_url && !searchTask.search_url)}
					<div class="mt-4">
						<TaskWhereEditor
							taskId={searchTask.id}
							feed={isFeed}
							initial={{
								search_places: searchTask.search_places ?? null,
								search_location: searchTask.search_location ?? null,
								search_remote_anywhere: searchTask.search_remote_anywhere ?? false
							}}
							onSaved={(saved) => {
								searchTask.search_places = saved.search_places;
								searchTask.search_location = saved.search_location;
								searchTask.search_remote_anywhere = saved.search_remote_anywhere;
							}}
						/>
					</div>
				{/if}
			</div>

			<div class="mt-6 border-t border-[var(--dash-border)] pt-4">
				<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">Filter preferences</h3>
				<p class="mb-3 text-xs text-[var(--dash-text-muted)]">
					The import applies these per platform: each option is set on the matching control of the
					platform's own filters.
				</p>
				<FilterEditor
					taskId={searchTask.id}
					initial={(searchTask.search_filters as Record<string, string | string[]>) ?? {}}
					onSaved={(saved) => {
						searchTask.search_filters = saved;
					}}
				/>
			</div>
		{/key}
	</Card>

	<!-- Scrape Configuration -->
	<Card padding="lg">
		{#key data.searchTask.id}
			<SearchTaskFields
				localBrowserAllowed={data.localBrowserAllowed}
				serverBrowserProvider={data.browserProvider}
				{searchTask}
				searchTaskId={searchTask.id}
				profileId={data.profileId}
				platformCredentials={data.platformCredentials}
				uiPreferences={data.uiPreferences as Record<string, unknown>}
				desktopConnected={desktopStatusChecked ? desktopConnected : null}
				{preferredDevice}
				{devices}
				verificationEmailAddress={data.verificationEmailAddress}
				userTimezone={time.tz || ''}
				timeFormat={time.tf}
				hideSourceFields={true}
				canEditSignInPage={data.canEditSignInPage}
				onSignInNow={canSignInNow ? signInNow : null}
				signingInNow={isOpeningBrowser}
				isStaff={data.isStaff}
			/>
		{/key}
	</Card>

	<BrowserView
		bind:this={browserView}
		bind:open={showBrowser}
		{searchTask}
		{preferredDevice}
		{isTunnelMode}
		{localVncUrl}
		isDemo={data.isDemo}
		{isBlocked}
		{currentRunId}
		{runs}
		{time}
		{intervention}
	/>

	<RunHistory {runs} taskId={searchTask.id} {profileSkillLevels} {time} />

	{#key data.searchTask.id}
		<TaskSettings taskId={data.searchTask.id} uiPreferences={data.uiPreferences} />
	{/key}
</div>
