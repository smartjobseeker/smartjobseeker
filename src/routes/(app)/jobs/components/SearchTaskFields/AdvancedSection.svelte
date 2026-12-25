<script lang="ts">
	// Background mode, and the debug screenshots staff can turn on.
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { TaskFields } from './task-fields.svelte.ts';

	let { fields, isStaff }: { fields: TaskFields; isStaff: boolean } = $props();

	const { isTunnelMode, keepMinimized, keepMinimizedField, debugScreenshotsField } =
		$derived(fields);
</script>

<div class="space-y-3">
	{#if isTunnelMode}
		<div class="flex flex-wrap items-center gap-3">
			<label class="flex cursor-pointer items-center gap-2">
				<input
					type="checkbox"
					checked={keepMinimized}
					onchange={(e) => {
						fields.keepMinimized = (e.target as HTMLInputElement).checked;
					}}
					class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
				/>
				<span class="text-sm text-[var(--dash-text-secondary)]">Background mode</span>
			</label>
			<AutoSaveIndicator field={keepMinimizedField} />
		</div>
		<p class="-mt-1 text-xs text-[var(--dash-text-muted)]">
			When enabled, Chrome won't steal focus while the import runs. Disable to watch tab switches in
			real-time via the browser view.
		</p>
	{/if}

	{#if isStaff}
		<div class="flex flex-wrap items-center gap-3">
			<label class="flex cursor-pointer items-center gap-2">
				<input
					type="checkbox"
					bind:checked={fields.debugScreenshots}
					class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
				/>
				<span class="text-sm text-[var(--dash-text-secondary)]">
					Capture a screenshot after every action
					<span class="text-[var(--dash-text-muted)]">(staff debug)</span>
				</span>
			</label>
			<AutoSaveIndicator field={debugScreenshotsField} />
		</div>
		<p class="-mt-1 text-xs text-[var(--dash-text-muted)]">
			Screenshots show up inline in the run logs. Off by default — extra ~200ms per action and disk
			usage per run.
		</p>
	{/if}
</div>
