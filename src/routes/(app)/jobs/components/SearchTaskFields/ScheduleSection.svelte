<script lang="ts">
	// Whether the task runs by itself, how often and when.
	import { resolve } from '$app/paths';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { buildHourOptions } from '#lib/format-date.ts';
	import { RUN_SPREAD_MINUTES } from '#lib/import-tasks/run-spread.ts';
	import type { TaskFields } from './task-fields.svelte.ts';
	import type { SearchTaskFieldsProps } from './types';

	let {
		fields,
		userTimezone,
		timeFormat
	}: Required<Pick<SearchTaskFieldsProps, 'userTimezone' | 'timeFormat'>> & {
		fields: TaskFields;
	} = $props();

	const { scheduleEnabled, scheduleField } = $derived(fields);

	const SCHEDULE_OPTIONS = [
		{ value: '24', label: 'Every day' },
		{ value: '48', label: 'Every 2 days' },
		{ value: '72', label: 'Every 3 days' },
		{ value: '120', label: 'Every 5 days' },
		{ value: '168', label: 'Every week' },
		{ value: '336', label: 'Every 2 weeks' }
	];
	const HOUR_OPTIONS = $derived(buildHourOptions(timeFormat));

	const selectClass =
		'rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]';
</script>

<div>
	<div class="flex flex-wrap items-center gap-2 text-sm text-[var(--dash-text)]">
		<select
			aria-label="How often"
			class={selectClass}
			bind:value={
				() => (scheduleEnabled ? fields.scheduleIntervalInput : ''),
				(chosen) => {
					fields.scheduleEnabled = chosen !== '';
					if (chosen) fields.scheduleIntervalInput = chosen;
				}
			}
		>
			<option value="">Only when I press Start</option>
			{#each SCHEDULE_OPTIONS as opt (opt.value)}
				<option value={opt.value}>{opt.label}</option>
			{/each}
		</select>
		{#if scheduleEnabled}
			{fields.isFeed ? 'at' : 'around'}
			<select aria-label="Time" class={selectClass} bind:value={fields.schedulePreferredHour}>
				{#each HOUR_OPTIONS as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		{/if}
		<AutoSaveIndicator field={scheduleField} />
	</div>
	{#if scheduleEnabled}
		<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
			{#if !fields.isFeed}
				Starts up to {RUN_SPREAD_MINUTES} minutes later, at a different moment each time.
			{/if}
			{#if userTimezone}
				In {userTimezone.split('/').pop()?.replace(/_/g, ' ')} time.
			{/if}
			<a href="{resolve('settings')}#timezone" class="underline hover:text-[var(--dash-primary)]">
				{userTimezone ? 'Change timezone' : 'Set your timezone'}
			</a>
		</p>
	{/if}
</div>
