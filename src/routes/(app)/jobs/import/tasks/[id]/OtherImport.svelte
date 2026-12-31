<script lang="ts">
	// The import that has the user's turn right now, so "Add to queue" says behind what.
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { searchTaskDisplayName } from '#lib/format.ts';
	import type { PageData } from './$types';

	let {
		other,
		startsAfter = false
	}: {
		other: NonNullable<PageData['otherImport']>;
		/** This import is queued behind it: said as a line of text, not a pill. */
		startsAfter?: boolean;
	} = $props();

	const CHECK_MS = 10_000;

	const says = $derived(
		other.status === 'blocked'
			? 'needs you'
			: other.status === 'queued'
				? 'is in the queue'
				: 'is running'
	);

	// It ends without this page hearing of it, and the page would go on saying it runs.
	const { id, status } = $derived(other);
	$effect(() => {
		const shown = { id, status };
		const timer = setInterval(async () => {
			if (document.hidden) return;
			try {
				const res = await fetch(`/api/import-tasks/${shown.id}/run`);
				if (res.ok && (await res.json()).status !== shown.status) await refreshAll();
			} catch {
				// The next check asks again.
			}
		}, CHECK_MS);
		return () => clearInterval(timer);
	});
</script>

{#if startsAfter}
	Starts after
	<a
		href={resolve('/(app)/jobs/import/tasks/[id]', { id: String(other.id) })}
		class="text-[var(--dash-primary)] hover:underline"
	>
		{searchTaskDisplayName(other.site, other.note)}
	</a>
{:else}
	<a
		href={resolve('/(app)/jobs/import/tasks/[id]', { id: String(other.id) })}
		class="group flex w-fit max-w-full items-center gap-2 rounded-full px-3 py-1 text-sm max-sm:self-center sm:max-w-xs {status ===
		'blocked'
			? 'bg-[var(--dash-warning-light)] text-[var(--dash-warning)]'
			: 'bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'}"
	>
		<span
			class="h-2 w-2 shrink-0 rounded-full bg-current {status === 'queued'
				? ''
				: 'motion-safe:animate-pulse'}"
		></span>
		<span class="truncate group-hover:underline">
			<span class="font-medium">{searchTaskDisplayName(other.site, other.note)}</span>
			{says}
		</span>
	</a>
{/if}
