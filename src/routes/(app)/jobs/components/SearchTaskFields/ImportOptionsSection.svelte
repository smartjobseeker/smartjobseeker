<script lang="ts">
	// How many jobs a run takes, and what it does with the ones they have already.
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
	import RadioGroup from '../../../components/RadioGroup.svelte';
	import NumberField from './NumberField.svelte';
	import type { TaskFields } from './task-fields.svelte.ts';

	let { fields }: { fields: TaskFields } = $props();

	const { skipExisting, skipExistingField } = $derived(fields);
</script>

<NumberField
	label="Most jobs per import"
	before="Up to"
	after="jobs each time"
	placeholder={String(MAX_JOBS_PER_RUN)}
	max={MAX_JOBS_PER_RUN}
	value={fields.maxJobsInput}
	field={fields.maxJobsField}
	oninput={(value) => {
		fields.maxJobsInput = value;
		fields.maxJobsEnabled = value !== '';
	}}
/>

<div role="group" aria-label="Jobs you already have">
	<p class="mb-1.5 text-xs font-medium text-[var(--dash-text-secondary)]">Jobs you already have</p>
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<RadioGroup
			options={[
				{ value: 'skip', label: 'Skip them' },
				{ value: 'update', label: 'Read them again for changes' }
			]}
			bind:value={
				() => (skipExisting ? 'skip' : 'update'),
				(chosen) => (fields.skipExisting = chosen === 'skip')
			}
		/>
		<AutoSaveIndicator field={skipExistingField} />
	</div>
</div>
