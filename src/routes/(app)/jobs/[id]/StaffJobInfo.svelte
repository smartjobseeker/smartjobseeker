<script lang="ts">
	// What staff see about a job's past: who imported it, and when it was imported
	// and scored.
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBan, faDownload } from '@fortawesome/free-solid-svg-icons';
	import { timeAgo } from '#lib/format.ts';
	import { formatDate, formatDateTime, formatDateTimeCompact } from '#lib/format-date.ts';
	import type { TimeFormat } from '#lib/format-date.ts';
	import { recommendationOf } from '#lib/match-recommendation.ts';
	import { getScoreGradient } from '#lib/score-colors.ts';
	import { jobHistory } from './staff-job-history.ts';

	let { data, job, match }: { data: PageData; job: PageData['job']; match: PageData['match'] } =
		$props();

	const tf = $derived((page.data as { timeFormat: TimeFormat }).timeFormat);

	/** A job that is imported every day has dozens, so the rest is a click away. */
	const SHOWN = 4;
	let showAll = $state(false);
	let history = $derived(
		jobHistory({
			importers: data.importers,
			scrapeHistory: data.scrapeHistory,
			matchHistory: data.matchHistory,
			match
		})
	);
	let shown = $derived(showAll ? history : history.slice(0, SHOWN));
</script>

<dl class="space-y-2 text-sm">
	<div class="flex items-baseline justify-between gap-4">
		<dt class="text-[var(--dash-text-secondary)]">Added</dt>
		<dd class="text-right text-[var(--dash-text)]">
			{formatDate(job.date_created)}
			<span class="text-[var(--dash-text-secondary)]">· {timeAgo(job.date_created)}</span>
		</dd>
	</div>
	{#if data.importers.length > 0}
		<div class="flex items-baseline justify-between gap-4">
			<dt class="shrink-0 text-[var(--dash-text-secondary)]">Imported by</dt>
			<dd class="flex min-w-0 flex-wrap justify-end gap-1">
				{#each data.importers as imp (imp.profileName)}
					<span
						class="rounded bg-[var(--dash-bg-inset)] px-1.5 py-0.5 text-xs text-[var(--dash-text)]"
						title={imp.scrapedAt ? formatDateTime(imp.scrapedAt, tf) : undefined}
					>
						{imp.profileName}
					</span>
				{/each}
			</dd>
		</div>
	{/if}
</dl>

{#if history.length > 0}
	<h3 class="mt-5 mb-3 text-sm font-medium text-[var(--dash-text)]">History</h3>
	<ol class="text-sm">
		{#each shown as event, i (i)}
			<li class="relative flex gap-3 pb-4 last:pb-0">
				{#if i < shown.length - 1}
					<span
						class="absolute top-7 bottom-0 left-[1.0625rem] w-px bg-[var(--dash-border)]"
						aria-hidden="true"
					></span>
				{/if}

				{#if event.kind === 'score' && !event.skipReason}
					{@const colors = getScoreGradient(event.score)}
					<span
						class="flex h-6 w-9 shrink-0 items-center justify-center rounded text-xs font-semibold"
						style="background-color: {colors.bg}; color: {colors.text};"
						title="Profile match, before preferences"
					>
						{event.score}%
					</span>
				{:else}
					<span
						class="flex h-6 w-9 shrink-0 items-center justify-center rounded bg-[var(--dash-bg-inset)] text-[var(--dash-text-secondary)]"
					>
						<FontAwesomeIcon icon={event.kind === 'import' ? faDownload : faBan} class="h-3 w-3" />
					</span>
				{/if}

				<div class="min-w-0 flex-1 pt-0.5">
					<div class="flex items-baseline justify-between gap-2">
						<span class="text-[var(--dash-text)]">
							{event.kind === 'import' ? 'Imported' : event.skipReason ? 'Not scored' : 'Scored'}
						</span>
						<time
							class="shrink-0 text-xs text-[var(--dash-text-secondary)]"
							title={formatDateTime(event.at, tf)}
						>
							{formatDateTimeCompact(event.at, tf)}
						</time>
					</div>
					{#if event.kind === 'score'}
						<p class="text-xs text-[var(--dash-text-secondary)]">
							{#if event.skills !== null && !event.skipReason}
								{event.skills}% skills ·
							{/if}
							{recommendationOf({ score: event.score, skip_reason: event.skipReason }).replace(
								/_/g,
								' '
							)}
						</p>
					{:else if event.by && data.importers.length > 1}
						<p class="truncate text-xs text-[var(--dash-text-secondary)]">{event.by}</p>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
	{#if history.length > SHOWN}
		<button
			type="button"
			onclick={() => (showAll = !showAll)}
			aria-expanded={showAll}
			class="mt-3 text-sm text-[var(--dash-primary)] hover:underline"
		>
			{showAll ? 'Show less' : `Show ${history.length - SHOWN} more`}
		</button>
	{/if}
{/if}

{#if data.thinProfile && data.matchHistory.length === 0}
	<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">
		An early score: the profile has no work history yet.
		<a
			href={resolve('/(app)/data/(transfer)/profile-import')}
			class="text-[var(--dash-primary)] hover:underline"
		>
			Add your CV
		</a>
	</p>
{/if}
