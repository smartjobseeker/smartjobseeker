<script lang="ts">
	// Where the task stands, and what it asks of the user.
	import type { InterventionProps } from './intervention';
	import type { TimeStyle } from './run-format';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { formatRunTime, relativeTime } from './run-format';
	import type { PageData } from './$types';
	import {
		faCheck,
		faClock,
		faCog,
		faCopy,
		faEnvelope,
		faExclamationTriangle,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';

	let {
		searchTask,
		canStart,
		isStarting = false,
		time,
		intervention,
		showForceStop,
		forceStop
	}: {
		searchTask: PageData['searchTask'];
		/** Nothing is left that stops it from running. */
		canStart: boolean;
		/** Start was pressed and the server has not answered: what is stored is the run before. */
		isStarting?: boolean;
		time: TimeStyle;
		intervention: InterventionProps;
		showForceStop: boolean;
		forceStop: () => void;
	} = $props();

	const {
		isMagicLink,
		isVerification,
		verificationEmailAddress,
		copiedVerifyEmail,
		copyVerificationEmail
	} = $derived(intervention);
</script>

<div class="flex min-w-0 items-center gap-3">
	{#if isStarting}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)]"
		>
			<Spinner size="w-5 h-5" color="var(--dash-primary)" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Starting...</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				Importing jobs from {searchTask.job_platform?.name || 'platform'}
			</p>
		</div>
	{:else if searchTask.status === 'queued'}
		<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-500/20">
			<FontAwesomeIcon icon={faClock} class="h-5 w-5 text-blue-500" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Queued</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">Waiting in queue to start...</p>
		</div>
	{:else if searchTask.status === 'running'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)]"
		>
			<Spinner size="w-5 h-5" color="var(--dash-primary)" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">
				{searchTask.status_message || 'Running...'}
			</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				Importing jobs from {searchTask.job_platform?.name || 'platform'}
			</p>
		</div>
	{:else if searchTask.status === 'blocked'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-warning-light)]"
		>
			<FontAwesomeIcon icon={faExclamationTriangle} class="h-5 w-5 text-[var(--dash-warning)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-warning)]">
				{searchTask.status_message}
			</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				{#if isMagicLink}
					Paste the login URL from your email below, then click Continue
				{:else}
					Complete the action in the browser view, then click Continue
				{/if}
			</p>
			{#if isVerification && verificationEmailAddress}
				<div
					class="mt-2 flex items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-2"
				>
					<FontAwesomeIcon
						icon={faEnvelope}
						class="h-3.5 w-3.5 shrink-0 text-[var(--dash-primary)]"
					/>
					<span class="text-xs text-[var(--dash-text-secondary)]">
						Or forward the verification email to:
					</span>
					<code class="font-mono text-xs break-all text-[var(--dash-primary)] select-all">
						{verificationEmailAddress}
					</code>
					<button
						onclick={copyVerificationEmail}
						class="shrink-0 p-1 transition-colors {copiedVerifyEmail
							? 'text-green-600'
							: 'text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]'}"
						title="Copy email address"
					>
						<FontAwesomeIcon icon={copiedVerifyEmail ? faCheck : faCopy} class="h-3 w-3" />
					</button>
					{#if copiedVerifyEmail}
						<span class="text-xs text-green-600">Copied!</span>
					{/if}
				</div>
			{/if}
		</div>
	{:else if searchTask.status === 'stopping'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-error-light)]"
		>
			<Spinner size="w-5 h-5" color="var(--dash-error)" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Stopping...</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				Waiting for the current action to finish
			</p>
			{#if showForceStop}
				<button onclick={forceStop} class="mt-1 text-sm text-[var(--dash-error)] hover:underline">
					Force stop
				</button>
			{/if}
		</div>
	{:else if searchTask.status === 'success'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-success-light)]"
		>
			<FontAwesomeIcon icon={faCheck} class="h-5 w-5 text-[var(--dash-success)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Completed</p>
			<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">
				{relativeTime(searchTask.last_run, time)}{#if searchTask.last_run_jobs_found}
					&nbsp;•&nbsp; {searchTask.last_run_jobs_found} jobs found{/if}
			</p>
			<p class="text-xs text-[var(--dash-text-muted)]">
				{formatRunTime(searchTask.last_run, time)}
			</p>
		</div>
	{:else if searchTask.status === 'partial'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-warning-light)]"
		>
			<FontAwesomeIcon icon={faExclamationTriangle} class="h-5 w-5 text-[var(--dash-warning)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Completed with issues</p>
			<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">
				{relativeTime(searchTask.last_run, time)} &nbsp;•&nbsp; {searchTask.status_message}
			</p>
			<p class="text-xs text-[var(--dash-text-muted)]">
				{formatRunTime(searchTask.last_run, time)}
			</p>
		</div>
	{:else if searchTask.status === 'error'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-error-light)]"
		>
			<FontAwesomeIcon icon={faTimes} class="h-5 w-5 text-[var(--dash-error)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-error)]">Failed</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				{searchTask.status_message}
			</p>
		</div>
	{:else if searchTask.status === 'cancelled'}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-error-light)]"
		>
			<FontAwesomeIcon icon={faTimes} class="h-5 w-5 text-[var(--dash-error)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Cancelled</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				{searchTask.status_message || 'Cancelled by user'}
			</p>
		</div>
	{:else if searchTask.last_run}
		<!-- Idle but has run before -->
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--dash-border)] bg-[var(--dash-bg)]"
		>
			<FontAwesomeIcon icon={faCog} class="h-5 w-5 text-[var(--dash-text-muted)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Idle</p>
			<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">
				Last run: {relativeTime(searchTask.last_run, time)}{#if searchTask.last_run_jobs_found}
					&nbsp;•&nbsp; {searchTask.last_run_jobs_found} jobs found{/if}
			</p>
			<p class="text-xs text-[var(--dash-text-muted)]">
				{formatRunTime(searchTask.last_run, time)}
			</p>
		</div>
	{:else}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--dash-border)] bg-[var(--dash-bg)]"
		>
			<FontAwesomeIcon icon={faCog} class="h-5 w-5 text-[var(--dash-text-muted)]" />
		</div>
		<div class="min-w-0">
			<p class="font-medium text-[var(--dash-text)]">Never run</p>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				{canStart
					? 'Click "Start" to begin importing jobs'
					: 'It can start once the setup above is done'}
			</p>
		</div>
	{/if}
</div>
