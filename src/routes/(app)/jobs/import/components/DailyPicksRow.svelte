<script lang="ts">
	/**
	 * The jobs this server finds by itself, as a row among the imports. Like
	 * theirs, it can be paused here and the rest is on its own page.
	 */
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBuilding, faExclamationTriangle } from '@fortawesome/free-solid-svg-icons';
	import { saveDailyPicks } from '#lib/import-tasks/save-daily-picks.ts';
	import type { DailyPicks } from '#lib/server/import-tasks/daily-picks.ts';

	let {
		picks,
		profileId,
		ago
	}: {
		picks: DailyPicks;
		profileId: number;
		/** "3h ago", as the other rows say it. */
		ago: (date: Date) => string;
	} = $props();

	/** What was chosen here and is not in `picks` yet. */
	let chosen = $state<boolean | null>(null);
	let failed = $state(false);
	const enabled = $derived(chosen ?? picks.enabled);

	async function toggle(e: Event) {
		// The whole row is a link.
		e.preventDefault();
		e.stopPropagation();
		const next = !enabled;
		chosen = next;
		failed = false;
		try {
			await saveDailyPicks(profileId, { enabled: next });
		} catch {
			chosen = !next;
			failed = true;
		}
	}
</script>

{#snippet logo(box: string, icon: string)}
	<div class="{box} flex items-center justify-center rounded-lg bg-[var(--dash-primary)]/10">
		<FontAwesomeIcon icon={faBuilding} class="{icon} text-[var(--dash-primary)]" />
	</div>
{/snippet}

<a
	href={resolve('/(app)/jobs/import/tasks/career-sites')}
	class="block rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 transition-colors hover:bg-[var(--dash-bg)] sm:p-4"
	data-testid="daily-picks"
>
	<div class="flex items-start gap-3">
		<div class="hidden flex-shrink-0 md:flex">{@render logo('h-12 w-12', 'h-6 w-6')}</div>

		<div class="min-w-0 flex-1">
			<h3 class="text-sm font-medium text-[var(--dash-text)] sm:text-base">
				Career sites &amp; remote job boards
				<span class="font-normal text-[var(--dash-text-secondary)]">—</span>
				<span class="text-sm font-normal text-[var(--dash-text-secondary)]">
					matched to your profile
				</span>
			</h3>

			<div class="mt-1.5 flex flex-wrap items-center gap-2">
				{#if enabled && picks.needs}
					<span
						class="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs whitespace-nowrap text-amber-600 dark:text-amber-400"
					>
						<FontAwesomeIcon icon={faExclamationTriangle} class="h-3 w-3" />
						Needs setup
					</span>
				{/if}
				<button
					type="button"
					role="switch"
					aria-checked={enabled}
					aria-label="Import from career sites and remote job boards"
					onclick={toggle}
					class="group flex cursor-pointer items-center gap-1.5 text-xs whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
				>
					<span
						class="relative inline-flex h-4 w-7 items-center rounded-full transition-colors {enabled
							? 'bg-green-500'
							: 'bg-[var(--dash-border)] group-hover:bg-[var(--dash-text-muted)]'}"
					>
						<span
							class="inline-block h-3 w-3 rounded-full bg-white shadow transition-transform {enabled
								? 'translate-x-3.5'
								: 'translate-x-0.5'}"
						></span>
					</span>
					{enabled ? 'Active' : 'Paused'}
				</button>
				<span
					class="rounded-full bg-purple-500/10 px-2 py-0.5 text-xs whitespace-nowrap text-purple-600 dark:text-purple-400"
				>
					Daily
				</span>
			</div>

			<div class="mt-2 text-xs text-[var(--dash-text-secondary)]">
				{#if failed}
					<p class="text-[var(--dash-error)]" role="alert">That wasn't saved. Try again.</p>
				{:else if picks.last}
					<span class="font-medium">Last found</span>
					{ago(picks.last.at)} ({picks.last.jobs}
					{picks.last.jobs === 1 ? 'job' : 'jobs'})
				{:else}
					<span class="text-[var(--dash-text-muted)]">Nothing found yet</span>
				{/if}
			</div>
		</div>

		<div class="flex-shrink-0 md:hidden">{@render logo('h-10 w-10', 'h-5 w-5')}</div>
	</div>
</a>
