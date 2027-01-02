<script lang="ts">
	/**
	 * The jobs this server finds by itself, as a row among the imports: on or
	 * off, and how many a day. It searches with the profile, so it has no
	 * keywords, page or schedule of its own.
	 */
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBuilding } from '@fortawesome/free-solid-svg-icons';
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

	const PER_DAY = [5, 10, 25, 50];

	/** What was chosen here and is not in `picks` yet. */
	let chosen = $state<{ enabled?: boolean; perDay?: number }>({});
	let failed = $state(false);
	const enabled = $derived(chosen.enabled ?? picks.enabled);
	const perDay = $derived(chosen.perDay ?? picks.perDay);

	async function save(change: { enabled?: boolean; perDay?: number }) {
		const before = { enabled, perDay };
		chosen = { ...chosen, ...change };
		failed = false;
		const res = await fetch('/api/job-preferences', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				profile_id: profileId,
				corpus_picks_enabled: change.enabled,
				corpus_picks_per_day: change.perDay
			})
		}).catch(() => null);
		if (res?.ok) return;
		chosen = before;
		failed = true;
	}
</script>

{#snippet logo(box: string, icon: string)}
	<div class="{box} flex items-center justify-center rounded-lg bg-[var(--dash-primary)]/10">
		<FontAwesomeIcon icon={faBuilding} class="{icon} text-[var(--dash-primary)]" />
	</div>
{/snippet}

<div
	class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 sm:p-4"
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
				<button
					type="button"
					role="switch"
					aria-checked={enabled}
					aria-label="Import from career sites and remote job boards"
					onclick={() => save({ enabled: !enabled })}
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
				<span
					class="rounded-full bg-green-500/10 px-2 py-0.5 text-xs whitespace-nowrap text-green-700 dark:text-green-400"
				>
					Doesn't use your plan
				</span>
			</div>

			<div class="mt-2 space-y-1.5 text-xs text-[var(--dash-text-secondary)]">
				<p>
					Brings in new openings that fit your profile and
					<a
						href={resolve('/(app)/jobs/import/config')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Job Preferences
					</a>.
				</p>
				{#if failed}
					<p class="text-[var(--dash-error)]" role="alert">That wasn't saved. Try again.</p>
				{/if}
				{#if enabled && picks.needs === 'preferences'}
					<p class="text-[var(--dash-warning)]">
						Pick your job types and work locations there first.
					</p>
				{:else if enabled && picks.needs === 'skills'}
					<p class="text-[var(--dash-warning)]">
						<a href={resolve('/(app)/profile/(data)/skills')} class="underline">Add your skills</a>
						first, so it knows what fits.
					</p>
				{/if}
				{#if picks.last}
					<p>
						<span class="font-medium">Last found</span>
						{ago(picks.last.at)} ({picks.last.jobs}
						{picks.last.jobs === 1 ? 'job' : 'jobs'})
					</p>
				{/if}
				{#if enabled}
					<label class="block">
						At most
						<select
							value={perDay}
							onchange={(e) => save({ perDay: Number(e.currentTarget.value) })}
							class="rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] py-0.5 pr-6 pl-2 text-xs text-[var(--dash-text)]"
						>
							{#each PER_DAY.includes(perDay) ? PER_DAY : [perDay, ...PER_DAY] as n (n)}
								<option value={n}>{n}</option>
							{/each}
						</select>
						jobs a day{picks.last ? '' : ', and up to 50 the first time'}
					</label>
				{/if}
			</div>
		</div>

		<div class="flex-shrink-0 md:hidden">{@render logo('h-10 w-10', 'h-5 w-5')}</div>
	</div>
</div>
