<script lang="ts">
	// The task's buttons: start and stop, the answers to a run that waits, and the
	// browser.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faExternalLinkAlt,
		faEye,
		faEyeSlash,
		faForward,
		faPlay,
		faStop
	} from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ImportTaskBlocker } from '#lib/import-tasks/readiness.ts';
	import type { TaskControl } from './task-control.svelte';

	let {
		searchTask,
		control,
		blockers,
		hasOtherRunning,
		isTunnelMode,
		isDemo,
		isOpeningBrowser,
		openBrowser,
		showBrowser = $bindable()
	}: {
		searchTask: PageData['searchTask'];
		control: TaskControl;
		blockers: ImportTaskBlocker[];
		hasOtherRunning: PageData['hasOtherRunning'];
		isTunnelMode: boolean;
		isDemo: boolean;
		isOpeningBrowser: boolean;
		openBrowser: () => void;
		showBrowser: boolean;
	} = $props();
</script>

<div class="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
	{#if searchTask.status === 'blocked'}
		<button
			onclick={() => control.sendFeedback('continue')}
			disabled={control.isSendingFeedback || control.feedbackSent}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-success)] px-4 py-2 text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
		>
			{#if control.isSendingFeedback || control.feedbackSent}
				<Spinner size="w-4 h-4" />
			{:else}
				<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
			{/if}
			<span>{control.feedbackSent ? 'Resuming...' : 'Continue'}</span>
		</button>
		<button
			onclick={() => control.sendFeedback('skip')}
			disabled={control.isSendingFeedback || control.feedbackSent}
			class="flex items-center justify-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
			title="Skip current action and move to next"
		>
			<FontAwesomeIcon icon={faForward} class="h-4 w-4" />
			<span>Skip</span>
		</button>
	{/if}

	{#if control.isRunning || control.isBlocked || control.isQueued || control.isStoppingStatus}
		<button
			onclick={control.stopScrape}
			disabled={control.isStopping || control.isStoppingStatus}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-error)] px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
		>
			{#if control.isStopping || control.isStoppingStatus}
				<Spinner size="w-4 h-4" />
				<span>Stopping...</span>
			{:else}
				<FontAwesomeIcon icon={faStop} class="h-4 w-4" />
				<span>Stop</span>
			{/if}
		</button>
	{:else}
		<button
			onclick={control.startScrape}
			disabled={control.isStarting || blockers.length > 0}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
		>
			{#if control.isStarting}
				<Spinner size="w-4 h-4" />
				<span>{hasOtherRunning ? 'Enqueuing...' : 'Starting...'}</span>
			{:else}
				<FontAwesomeIcon icon={faPlay} class="h-4 w-4" />
				<span>{hasOtherRunning ? 'Enqueue' : 'Start'}</span>
			{/if}
		</button>
	{/if}

	{#if isTunnelMode && !isDemo && !control.browserLive}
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

	{#if !isTunnelMode || control.browserLive}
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
