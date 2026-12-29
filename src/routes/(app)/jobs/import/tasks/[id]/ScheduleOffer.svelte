<script lang="ts">
	// Once an import brought something in: whether it should run by itself from now on.
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCalendar } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../components/Card.svelte';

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

<Card>
	<div class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:px-6">
		<FontAwesomeIcon icon={faCalendar} class="h-4 w-4 text-[var(--dash-primary)]" />
		<p class="min-w-0 flex-1 text-sm text-[var(--dash-text)]">
			Get new jobs from {siteName} every week, without pressing Start?
		</p>
		<div class="flex flex-wrap items-center gap-4 text-sm">
			<button
				type="button"
				onclick={runWeekly}
				disabled={saving}
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
			>
				{saving ? 'Saving...' : 'Every week'}
			</button>
			<a
				href="{resolve('/(app)/jobs/import/tasks/[id]/settings', {
					id: String(taskId)
				})}?open=schedule"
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
</Card>
