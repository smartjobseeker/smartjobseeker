<script lang="ts">
	// Once an import brought something in: whether it should run by itself from now on.
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCalendar } from '@fortawesome/free-solid-svg-icons';

	let {
		taskId,
		siteName,
		onScheduled,
		onDismiss
	}: {
		taskId: number;
		siteName: string;
		/** The schedule is saved. */
		onScheduled: () => void;
		onDismiss: () => void;
	} = $props();

	const WEEK_HOURS = 7 * 24;

	let saving = $state(false);
	let failed = $state(false);

	async function runWeekly() {
		saving = true;
		failed = false;
		try {
			const res = await fetch(`/api/import-tasks/${taskId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ schedule_interval_hours: WEEK_HOURS })
			});
			if (!res.ok) throw new Error(`Save failed (${res.status})`);
			onScheduled();
		} catch (err) {
			console.error(err);
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

<!-- In the import's card, beside its Start button, which stays the one filled button there. -->
<div
	class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/5 p-4"
>
	<FontAwesomeIcon icon={faCalendar} class="h-4 w-4 text-[var(--dash-primary)]" />
	<p class="min-w-48 flex-1 text-sm text-[var(--dash-text)]">
		Get new jobs from {siteName} every week, without pressing Start?
	</p>
	<div class="flex flex-wrap items-center gap-4 text-sm">
		<button
			type="button"
			onclick={runWeekly}
			disabled={saving}
			class="rounded-lg border border-[var(--dash-primary)] px-4 py-2 text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary)]/10 disabled:opacity-50"
		>
			{saving ? 'Saving...' : 'Every week'}
		</button>
		<a
			href="{resolve('/(app)/jobs/import/tasks/[id]', {
				id: String(taskId)
			})}?settings=schedule"
			class="text-[var(--dash-primary)] hover:underline"
		>
			Another schedule
		</a>
		<button
			type="button"
			onclick={onDismiss}
			class="text-[var(--dash-text-secondary)] hover:underline"
		>
			No thanks
		</button>
	</div>
	{#if failed}
		<p role="alert" class="w-full text-sm text-[var(--dash-error)]">
			Couldn't save the schedule. Please try again.
		</p>
	{/if}
</div>
