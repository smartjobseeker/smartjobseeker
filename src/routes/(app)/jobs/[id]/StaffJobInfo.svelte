<script lang="ts">
	// What staff see about a job's past: who imported it, and when it was scored.
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { timeAgo } from '#lib/format.ts';
	import { formatDateLong, formatDateTime as fmtDateTime } from '#lib/format-date.ts';
	import type { TimeFormat } from '#lib/format-date.ts';
	import { recommendationOf } from '#lib/match-recommendation.ts';

	let { data, job, match }: { data: PageData; job: PageData['job']; match: PageData['match'] } =
		$props();

	const tf = $derived((page.data as { timeFormat: TimeFormat }).timeFormat);

	function formatDate(date: Date | string | null): string {
		return formatDateLong(date);
	}

	function formatDateTime(date: Date | string | null): string {
		return fmtDateTime(date, tf);
	}
</script>

<!-- Metadata -->
<dl class="space-y-2 text-sm">
	<div class="flex justify-between">
		<dt class="text-[var(--dash-text-secondary)]">Job ID</dt>
		<dd class="text-[var(--dash-text)]">{job.id}</dd>
	</div>
	<!-- The jobs table has no source_id column; previous "Source ID"
                 row referenced a field that doesn't exist in the schema. -->

	<div class="flex justify-between">
		<dt class="text-[var(--dash-text-secondary)]">Added</dt>
		<dd class="text-[var(--dash-text)]">
			{timeAgo(job.date_created)}
			<span class="text-[var(--dash-text-muted)]/50">{formatDate(job.date_created)}</span>
		</dd>
	</div>
</dl>

<!-- Imported By -->
{#if data.importers.length > 0}
	<div class="mt-4">
		<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Imported By</p>
		<ul class="space-y-1 text-sm text-[var(--dash-text)]">
			{#each data.importers as imp (imp.profileName)}
				<li>
					<span class="font-medium">{imp.profileName}</span>
					{#if imp.scrapedAt}
						<span class="text-[var(--dash-text-muted)]">
							— {formatDateTime(imp.scrapedAt)}
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	</div>
{/if}

<!-- Match History -->
{#if data.matchHistory.length > 0}
	<div class="mt-4">
		<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Match History</p>
		<ul class="space-y-2 text-sm">
			{#each data.matchHistory as entry, i (i)}
				<li class="flex items-start justify-between gap-2">
					<div class="text-[var(--dash-text)]">
						<span class="font-medium">{entry.score}/100</span>
						{#if entry.skill_match_percentage != null}
							<span class="text-[var(--dash-text-muted)]">
								({entry.skill_match_percentage}% skills)
							</span>
						{/if}
						<span class="text-[var(--dash-text-muted)]">
							— {recommendationOf(entry).replace(/_/g, ' ')}
						</span>
					</div>
					<span class="shrink-0 whitespace-nowrap text-[var(--dash-text-muted)]">
						{formatDateTime(entry.date_created)}
					</span>
				</li>
			{/each}
		</ul>
	</div>
{:else if match}
	<div class="mt-4">
		<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Match Info</p>
		<dl class="space-y-1 text-sm">
			<div class="flex justify-between">
				<dt class="text-[var(--dash-text-secondary)]">Matched</dt>
				<dd class="text-[var(--dash-text)]">{formatDateTime(match.date_created)}</dd>
			</div>
			<div class="flex justify-between">
				<dt class="text-[var(--dash-text-secondary)]">Score</dt>
				<dd class="text-[var(--dash-text)]">{match.score}/100</dd>
			</div>
			<div class="flex justify-between">
				<dt class="text-[var(--dash-text-secondary)]">Recommendation</dt>
				<dd class="text-[var(--dash-text)]">
					{recommendationOf(match).replace(/_/g, ' ')}
				</dd>
			</div>
		</dl>
		{#if data.thinProfile}
			<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
				An early score: your profile has no work history yet, so the matcher has little to go on.
				<a
					href={resolve('/(app)/data/(transfer)/profile-import')}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Add your CV
				</a> to sharpen it.
			</p>
		{/if}
	</div>
{/if}

<!-- Scrape History -->
{#if data.scrapeHistory.length > 0}
	<div class="mt-4">
		<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Import history</p>
		<ul class="space-y-1 text-sm text-[var(--dash-text)]">
			{#each data.scrapeHistory as entry, i (i)}
				<li>{formatDateTime(entry.processed_at)}</li>
			{/each}
		</ul>
	</div>
{/if}
