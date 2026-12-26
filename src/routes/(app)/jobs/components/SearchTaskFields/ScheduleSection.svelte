<script lang="ts">
	// Whether the task runs by itself, how often and when.
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPenToSquare } from '@fortawesome/free-solid-svg-icons';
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

	// Schedule options (shared)
	const SCHEDULE_OPTIONS = [
		{ value: '24', label: 'Every day' },
		{ value: '48', label: 'Every 2 days' },
		{ value: '72', label: 'Every 3 days' },
		{ value: '120', label: 'Every 5 days' },
		{ value: '168', label: 'Every week' },
		{ value: '336', label: 'Every 2 weeks' }
	];

	const HOUR_OPTIONS = $derived(buildHourOptions(timeFormat));
</script>

<div class="space-y-3">
	<!-- Edit mode: toggle + frequency + preferred hour -->
	<label class="flex cursor-pointer items-center gap-2">
		<input
			type="checkbox"
			bind:checked={fields.scheduleEnabled}
			class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
		/>
		<span class="text-sm text-[var(--dash-text)]">Enable auto-run</span>
	</label>
	{#if scheduleEnabled}
		<div class="space-y-3 pl-6">
			<div class="flex items-center gap-2">
				<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]"> Frequency </span>
				<select
					bind:value={fields.scheduleIntervalInput}
					class="rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)]"
				>
					{#each SCHEDULE_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			</div>
			<div>
				<span class="mb-1 block text-sm text-[var(--dash-text-secondary)]"> Preferred time </span>
				<div class="flex items-center gap-2">
					<select
						bind:value={fields.schedulePreferredHour}
						class="rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)]"
					>
						{#each HOUR_OPTIONS as opt (opt.value)}
							<option value={opt.value}>{opt.label}</option>
						{/each}
					</select>
					{#if userTimezone}
						<span class="text-xs text-[var(--dash-text-muted)]">
							{userTimezone.split('/').pop()?.replace(/_/g, ' ')}
						</span>
						<a
							href="{resolve('settings')}#timezone"
							class="text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
							title="Change timezone"
						>
							<FontAwesomeIcon icon={faPenToSquare} class="h-3 w-3" />
						</a>
					{:else}
						<a
							href="{resolve('settings')}#timezone"
							class="text-xs text-[var(--dash-text-muted)] underline hover:text-[var(--dash-primary)]"
						>
							Set timezone
						</a>
					{/if}
				</div>
				{#if !fields.isFeed}
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						Starts at a different moment each time, up to {RUN_SPREAD_MINUTES} minutes after this.
					</p>
				{/if}
			</div>
		</div>
	{/if}
	<AutoSaveIndicator field={scheduleField} />
</div>
