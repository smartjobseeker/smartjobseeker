<script lang="ts" generics="Task extends { id: number }">
	/**
	 * After several imports were added at once: starts the ones that can run, in one
	 * go. The others need a device or a sign-in first, on their own page.
	 */
	import { refreshAll } from '$app/navigation';
	import Spinner from '#lib/components/Spinner.svelte';

	interface Props {
		tasks: Task[];
		/** Whether it can run without anything to do first. */
		isReady: (task: Task) => boolean;
		onDone: () => void;
	}
	let { tasks, isReady, onDone }: Props = $props();

	let starting = $state(false);
	let error = $state<string | null>(null);
	let started = $state(0);

	const ready = $derived(tasks.filter(isReady));
	const waiting = $derived(tasks.length - ready.length);
	const imports = (n: number) => (n === 1 ? '1 import' : `${n} imports`);

	async function startAll() {
		starting = true;
		error = null;
		let count = 0;
		for (const task of ready) {
			try {
				const res = await fetch(`/api/import-tasks/${task.id}/run`, { method: 'POST' });
				if (!res.ok) {
					error = (await res.json().catch(() => null))?.message ?? 'An import did not start.';
					// What refuses one, such as a plan that has run out, refuses the rest.
					break;
				}
				count++;
			} catch {
				error = 'An import did not start. Check your connection and try again.';
				break;
			}
		}
		started = count;
		await refreshAll();
		starting = false;
	}
</script>

<div
	role="status"
	class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
>
	<div class="min-w-0 flex-1 space-y-1 text-sm">
		<p class="font-medium text-[var(--dash-text)]">
			{started > 0 ? `${imports(started)} started.` : `${imports(tasks.length)} added.`}
		</p>
		{#if waiting > 0}
			<p class="text-[var(--dash-text-secondary)]">
				{waiting === 1 ? '1 needs' : `${waiting} need`} a device or a sign-in first. Open {waiting ===
				1
					? 'it'
					: 'them'} below to see what.
			</p>
		{/if}
		{#if error}
			<p role="alert" class="text-[var(--dash-error)]">{error}</p>
		{/if}
	</div>
	{#if started === 0 && ready.length > 0}
		<button
			type="button"
			onclick={startAll}
			disabled={starting}
			class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
		>
			{#if starting}<Spinner size="w-4 h-4" />{/if}
			Start {waiting > 0 ? imports(ready.length) : 'them'} now
		</button>
	{/if}
	<button
		type="button"
		onclick={onDone}
		class="text-sm text-[var(--dash-text-secondary)] hover:underline"
	>
		Close
	</button>
</div>
