<script lang="ts">
	// The small print under the status: when the task runs next, and on which device.
	import type { TimeStyle } from './run-format';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCalendar, faDesktop } from '@fortawesome/free-solid-svg-icons';
	import { formatRunTime, timeUntil } from './run-format';
	import type { PageData } from './$types';
	import type { PreferredDevice } from './desktop-status.svelte';

	let {
		searchTask,
		time,
		device
	}: {
		searchTask: PageData['searchTask'];
		time: TimeStyle;
		/** The device it runs on, or null when it has none or needs none. */
		device: PreferredDevice | null;
	} = $props();

	const nextRun = $derived(
		searchTask.schedule_interval_hours ? searchTask.next_scheduled_run : null
	);
</script>

{#if nextRun || device}
	<div
		class="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--dash-text-secondary)]"
	>
		{#if nextRun}
			<span class="flex items-center gap-1.5" title={formatRunTime(nextRun, time)}>
				<FontAwesomeIcon icon={faCalendar} class="h-3 w-3" />
				Next run {timeUntil(nextRun)}
			</span>
		{/if}
		{#if device}
			<span class="flex items-center gap-1.5">
				<FontAwesomeIcon icon={faDesktop} class="h-3 w-3 text-green-500" />
				{device.apiKeyName}
				{#if device.isShared && device.ownerLabel}
					<span class="text-[var(--dash-text-muted)]">(shared by {device.ownerLabel})</span>
				{/if}
			</span>
		{/if}
	</div>
{/if}
