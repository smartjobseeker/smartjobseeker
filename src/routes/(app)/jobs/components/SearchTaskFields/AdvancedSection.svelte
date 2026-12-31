<script lang="ts">
	// What hardly anybody needs: where in the list a run starts and stops, whether
	// the browser stays in the background, and the staff's debug screenshots.
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import ToggleSwitch from '../../../components/ToggleSwitch.svelte';
	import NumberField from './NumberField.svelte';
	import type { TaskFields } from './task-fields.svelte.ts';

	let { fields, isStaff }: { fields: TaskFields; isStaff: boolean } = $props();

	const { isTunnelMode, keepMinimizedField, debugScreenshotsField } = $derived(fields);
</script>

<NumberField
	label="Stop after this many jobs you already have"
	before="Stop after"
	after="jobs in a row that you already have"
	placeholder="Off"
	value={fields.stopAfterDuplicatesInput}
	field={fields.stopAfterDuplicatesField}
	oninput={(value) => {
		fields.stopAfterDuplicatesInput = value;
		fields.stopAfterDuplicatesEnabled = value !== '';
	}}
/>
<NumberField
	label="Skip this many jobs at the top of the list"
	before="Skip the first"
	after="jobs of the list"
	placeholder="Off"
	value={fields.skipFirstInput}
	field={fields.skipFirstField}
	oninput={(value) => {
		fields.skipFirstInput = value;
		fields.skipFirstEnabled = value !== '';
	}}
/>
{#if isTunnelMode}
	<div class="flex flex-wrap items-center gap-3 text-sm">
		<ToggleSwitch
			bind:checked={fields.keepMinimized}
			label="Keep the browser in the background"
			description="It doesn't come to the front of your screen while an import runs."
		/>
		<AutoSaveIndicator field={keepMinimizedField} />
	</div>
{/if}
{#if isStaff}
	<div class="flex flex-wrap items-center gap-3 text-sm">
		<ToggleSwitch
			bind:checked={fields.debugScreenshots}
			label="Screenshot after every action (staff)"
			description="Shown in the run's log. Takes about 200 ms per action, and disk space."
		/>
		<AutoSaveIndicator field={debugScreenshotsField} />
	</div>
{/if}
