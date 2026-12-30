<script lang="ts">
	// The task's buttons: start and stop, the answers to a run that waits, and the
	// view of the browser while a run has it.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faDesktop,
		faForward,
		faPlay,
		faStop,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ImportTaskBlocker } from '#lib/import-tasks/readiness.ts';
	import type { TaskControl } from './task-control.svelte';

	let {
		searchTask,
		control,
		blockers,
		hasOtherRunning,
		canWatch,
		wide,
		showBrowser = $bindable()
	}: {
		searchTask: PageData['searchTask'];
		control: TaskControl;
		blockers: ImportTaskBlocker[];
		/** Another import is under way, so this one waits its turn. */
		hasOtherRunning: boolean;
		/** A run has a browser this user may see. */
		canWatch: boolean;
		/** The browser is shown in the page, not over it. */
		wide: boolean;
		showBrowser: boolean;
	} = $props();

	const startLabel = $derived(
		hasOtherRunning ? 'Add to queue' : searchTask.status === 'error' ? 'Try again' : 'Start'
	);
</script>

<div class="flex flex-wrap items-center gap-2 max-sm:*:flex-1 sm:shrink-0">
	<!-- First: a run that waits for something wants it done there. In the page there is a
	     bar where the browser was (HiddenBrowser), so this is for when it waits. -->
	{#if canWatch && !showBrowser && !control.isStoppingStatus && (!wide || control.isBlocked)}
		<button
			onclick={() => (showBrowser = true)}
			class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] max-sm:!basis-full"
		>
			<FontAwesomeIcon icon={faDesktop} class="h-4 w-4" />
			<span class="whitespace-nowrap">
				{control.isBlocked ? 'Open the browser' : 'Watch the browser'}
			</span>
		</button>
	{/if}

	<!-- The browser view has these two itself, right under the browser. -->
	{#if searchTask.status === 'blocked' && !showBrowser}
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
			class="flex items-center justify-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-2 text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-error-light)] disabled:cursor-not-allowed disabled:opacity-50 sm:justify-start"
		>
			{#if control.isStopping || control.isStoppingStatus}
				<Spinner size="w-4 h-4" />
				<span>{control.isQueued ? 'Cancelling...' : 'Stopping...'}</span>
			{:else}
				<FontAwesomeIcon icon={control.isQueued ? faXmark : faStop} class="h-4 w-4" />
				<span>{control.isQueued ? "Don't start" : 'Stop'}</span>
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
				<span>{hasOtherRunning ? 'Adding...' : 'Starting...'}</span>
			{:else}
				<FontAwesomeIcon icon={faPlay} class="h-4 w-4" />
				<span>{startLabel}</span>
			{/if}
		</button>
	{/if}
</div>
