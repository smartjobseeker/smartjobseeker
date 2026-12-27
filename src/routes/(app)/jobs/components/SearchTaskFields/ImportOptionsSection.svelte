<script lang="ts">
	// How many jobs a run takes, and what it does with the ones it has seen.
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
	import type { TaskFields } from './task-fields.svelte.ts';

	let { fields }: { fields: TaskFields } = $props();

	const {
		maxJobsEnabled,
		maxJobsField,
		skipExisting,
		skipExistingField,
		stopAfterDuplicatesEnabled,
		stopAfterDuplicatesField,
		skipFirstEnabled,
		skipFirstField
	} = $derived(fields);
</script>

<div class="space-y-3">
	<!-- Max jobs -->
	<div class="flex flex-wrap items-center gap-3">
		<label class="flex cursor-pointer items-center gap-2">
			<input
				type="checkbox"
				checked={maxJobsEnabled}
				onchange={(e) => {
					fields.maxJobsEnabled = (e.target as HTMLInputElement).checked;
				}}
				class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
			/>
			<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]">
				Max jobs to process
			</span>
		</label>
		<input
			type="number"
			min="1"
			max={MAX_JOBS_PER_RUN}
			placeholder="No limit"
			bind:value={fields.maxJobsInput}
			onblur={maxJobsField.flush}
			autocomplete="off"
			disabled={!maxJobsEnabled}
			class="w-24 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] disabled:opacity-40"
		/>
		<AutoSaveIndicator field={maxJobsField} />
	</div>

	<!-- Duplicate jobs behavior -->
	<div class="flex flex-wrap items-center gap-3">
		<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]">
			Duplicate jobs
		</span>
		<div class="flex overflow-hidden rounded-md border border-[var(--dash-border)]">
			<button
				type="button"
				onclick={() => {
					fields.skipExisting = false;
				}}
				class={`px-3 py-1 text-xs font-medium transition-colors ${
					!skipExisting
						? 'bg-[var(--dash-primary)] text-white'
						: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-surface)]'
				}`}
			>
				Update
			</button>
			<button
				type="button"
				onclick={() => {
					fields.skipExisting = true;
				}}
				class={`px-3 py-1 text-xs font-medium transition-colors ${
					skipExisting
						? 'bg-[var(--dash-primary)] text-white'
						: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-surface)]'
				}`}
			>
				Skip
			</button>
		</div>
		<AutoSaveIndicator field={skipExistingField} />
	</div>

	<!-- Stop after duplicates -->
	<div class="flex flex-wrap items-center gap-3">
		<label class="flex cursor-pointer items-center gap-2">
			<input
				type="checkbox"
				checked={stopAfterDuplicatesEnabled}
				onchange={(e) => {
					fields.stopAfterDuplicatesEnabled = (e.target as HTMLInputElement).checked;
				}}
				class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
			/>
			<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]"> Stop after </span>
		</label>
		<input
			type="number"
			min="1"
			placeholder="Off"
			bind:value={fields.stopAfterDuplicatesInput}
			onblur={stopAfterDuplicatesField.flush}
			autocomplete="off"
			disabled={!stopAfterDuplicatesEnabled}
			class="w-20 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] disabled:opacity-40"
		/>
		<span
			class="text-sm text-[var(--dash-text-secondary)]"
			class:opacity-40={!stopAfterDuplicatesEnabled}
		>
			duplicates in a row
		</span>
		<AutoSaveIndicator field={stopAfterDuplicatesField} />
	</div>

	<!-- Skip first -->
	<div class="flex flex-wrap items-center gap-3">
		<label class="flex cursor-pointer items-center gap-2">
			<input
				type="checkbox"
				checked={skipFirstEnabled}
				onchange={(e) => {
					fields.skipFirstEnabled = (e.target as HTMLInputElement).checked;
				}}
				class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
			/>
			<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]"> Skip first </span>
		</label>
		<input
			type="number"
			min="1"
			placeholder="Off"
			bind:value={fields.skipFirstInput}
			onblur={skipFirstField.flush}
			autocomplete="off"
			disabled={!skipFirstEnabled}
			class="w-20 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] disabled:opacity-40"
		/>
		<span class="text-sm text-[var(--dash-text-secondary)]" class:opacity-40={!skipFirstEnabled}>
			jobs
		</span>
		<AutoSaveIndicator field={skipFirstField} />
	</div>
</div>
