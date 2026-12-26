<script lang="ts">
	// When the task runs by itself.
	import type { TimeStyle } from './run-format';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { formatRunTime } from './run-format';
	import type { PageData } from './$types';
	import { scheduleWords } from '#lib/import-tasks/schedule-words.ts';
	import { faCalendar } from '@fortawesome/free-solid-svg-icons';

	let {
		searchTask,
		userTimezone,
		time
	}: {
		searchTask: PageData['searchTask'];
		userTimezone: PageData['userTimezone'];
		time: TimeStyle;
	} = $props();
</script>

{#if searchTask.schedule_interval_hours}
	<div class="mt-4 space-y-1.5">
		<h3 class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase">
			Schedule
		</h3>
		<div class="space-y-1 text-xs text-[var(--dash-text-secondary)]">
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faCalendar} class="h-3 w-3" />
				<span>
					Auto-runs {scheduleWords(
						searchTask.schedule_interval_hours,
						searchTask.schedule_preferred_hour ?? 9,
						searchTask.job_platform?.fetch_mode === 'feed'
					)}{userTimezone ? ` (${userTimezone.split('/').pop()?.replace(/_/g, ' ')})` : ''}
				</span>
			</div>
			{#if searchTask.next_scheduled_run}
				{@const nextRun = new Date(searchTask.next_scheduled_run)}
				{@const diffMs = nextRun.getTime() - Date.now()}
				<div class="ml-5 flex items-center gap-2">
					<span>
						Next run {#if diffMs <= 0}due now{:else}{@const diffMins = Math.floor(
								diffMs / 60000
							)}{@const diffHours = Math.floor(diffMs / 3600000)}{@const diffDays = Math.floor(
								diffMs / 86400000
							)}{diffDays >= 1
								? `in ${diffDays}d ${diffHours % 24}h`
								: diffHours > 0
									? `in ${diffHours}h ${diffMins % 60}m`
									: `in ${diffMins}m`}{/if}
					</span>
					<span class="text-[var(--dash-text-muted)]">
						{formatRunTime(searchTask.next_scheduled_run, time)}
					</span>
				</div>
			{/if}
		</div>
	</div>
{/if}
