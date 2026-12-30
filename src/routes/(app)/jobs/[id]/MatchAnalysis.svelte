<script lang="ts">
	// How well the job fits: the written analysis, and what the posting asks for that
	// the profile does not show.
	import type { PageData } from './$types';
	import AiLabel from '#lib/components/AiLabel.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faTimes, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { missYours, requirementCap, type RequirementMiss } from '#lib/job-requirements.ts';

	let { match, jobId }: { match: PageData['match']; jobId: number } = $props();

	// The posting's formal requirements this profile does not show it meets
	// (lib/job-requirements.ts). Hard ones cap the score and get a block; the
	// rest are a quieter line under the analysis.
	let requirementMisses = $derived(
		(match?.requirement_misses as RequirementMiss[] | null | undefined) ?? []
	);
	let hardMisses = $derived(requirementMisses.filter((m) => m.severity === 'hard'));
	let softMisses = $derived(requirementMisses.filter((m) => m.severity === 'soft'));
	let checkMisses = $derived(requirementMisses.filter((m) => m.severity === 'check'));
	let scoreCap = $derived(
		match && match.score_uncapped !== null && match.score_uncapped > match.score
			? requirementCap(hardMisses)
			: null
	);

	/**
	 * The match's summary, strengths and gaps. A match Jev scored has none until
	 * the job is first opened, so the page asks for them once it is open, never
	 * from `load`, which the app runs on hover (oss ai-chat/match-explanation.ts).
	 * Keyed on the match as last scored: a re-score writes the row anew without
	 * text, and the old score's text must not stand in for the new one's.
	 */
	type MatchText = { summary: string; strengths: string[]; gaps: string[] };
	const texts = (value: unknown) =>
		Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
	let matchKey = $derived(match ? `${match.id}:${String(match.date_updated)}` : '');
	let needsMatchText = $derived(
		!!match && match.skip_reason == null && match.match_summary == null
	);
	let writtenText = $state<{ key: string; text: MatchText } | null>(null);
	let writingKey = $state('');
	let writeFailedKey = $state('');
	let matchText: MatchText = $derived(
		writtenText && writtenText.key === matchKey
			? writtenText.text
			: {
					summary: match?.match_summary ?? '',
					strengths: texts(match?.strengths),
					gaps: texts(match?.gaps)
				}
	);
	let isWritingMatchText = $derived(
		needsMatchText && writtenText?.key !== matchKey && writeFailedKey !== matchKey
	);

	async function writeMatchText(key: string, jobId: number) {
		writingKey = key;
		try {
			const res = await fetch(`/api/jobs/${jobId}/match-explanation`, { method: 'POST' });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			writtenText = { key, text: (await res.json()) as MatchText };
		} catch {
			writeFailedKey = key;
		} finally {
			if (writingKey === key) writingKey = '';
		}
	}

	$effect(() => {
		const key = matchKey;
		if (!needsMatchText || writtenText?.key === key) return;
		if (writingKey === key || writeFailedKey === key) return;
		void writeMatchText(key, jobId);
	});
</script>

<!-- Match Analysis Card -->
<Card padding="lg">
	<h2 class="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--dash-text)]">
		Match Analysis
		{#if match && match.skip_reason !== 'filtered_out'}<AiLabel />{/if}
	</h2>

	{#if match && match.skip_reason === 'filtered_out'}
		<!-- Filtered out - didn't pass eligibility -->
		<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
			This job was filtered out before AI scoring because it doesn't fit your profile preferences.
		</p>

		{#if match.gaps && Array.isArray(match.gaps) && match.gaps.length > 0}
			<ul class="space-y-2">
				{#each match.gaps as gap, i (i)}
					<li class="flex items-start gap-2 text-sm">
						<FontAwesomeIcon icon={faTimes} class="mt-1 h-3 w-3 flex-shrink-0 text-red-500" />
						<span class="text-[var(--dash-text)]">{gap}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if match}
		<!-- AI-scored match -->
		{#if isWritingMatchText}
			<p class="mb-4 flex items-center gap-2 text-sm text-[var(--dash-text-muted)]">
				<Spinner size="w-4 h-4" />
				Writing the analysis…
			</p>
		{:else if needsMatchText && writeFailedKey === matchKey}
			<p class="mb-4 text-sm text-[var(--dash-text-muted)]">
				The analysis could not be written.
				<button
					type="button"
					onclick={() => (writeFailedKey = '')}
					class="text-[var(--dash-primary)] underline hover:text-[var(--dash-primary-hover)]"
				>
					Try again
				</button>
			</p>
		{/if}

		{#if hardMisses.length > 0}
			<!-- A formal requirement the posting leaves no way round, which the
				 profile does not show: it caps the score, so say so before the
				 analysis, which was written without it. -->
			<div
				class="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-700/60 dark:bg-amber-950/30"
			>
				<p class="mb-1.5 text-sm font-medium text-[var(--dash-text)]">
					{hardMisses.length === 1
						? 'Asks for something your profile does not show'
						: 'Asks for things your profile does not show'}
				</p>
				<ul class="space-y-1.5">
					{#each hardMisses as miss, i (i)}
						<li class="flex items-start gap-2 text-sm">
							<FontAwesomeIcon
								icon={faTriangleExclamation}
								class="mt-1 h-3 w-3 flex-shrink-0 text-amber-600 dark:text-amber-400"
							/>
							<span class="text-[var(--dash-text)]">
								“{miss.text}”
								<span class="text-[var(--dash-text-secondary)]">{missYours(miss)}</span>
							</span>
						</li>
					{/each}
				</ul>
				{#if scoreCap !== null && match.score_uncapped !== null}
					<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
						Profile match capped at {scoreCap} (it was {match.score_uncapped}). If your profile is
						missing it, add it and it goes back up.
					</p>
				{/if}
			</div>
		{/if}

		{#if match.preference_misses && match.preference_misses.length > 0}
			<!-- A job the applicant added by hand is scored even where it falls
				 outside their preferences; an imported one would have been
				 filtered out. Shown before the analysis, which does not know. -->
			<div
				class="mb-4 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2.5"
			>
				<p class="mb-1.5 text-sm text-[var(--dash-text-secondary)]">
					Outside your preferences. Scored anyway, since you added it yourself.
				</p>
				<ul class="space-y-1">
					{#each match.preference_misses as miss, i (i)}
						<li class="flex items-start gap-2 text-sm">
							<FontAwesomeIcon
								icon={faTimes}
								class="mt-1 h-3 w-3 flex-shrink-0 text-[var(--dash-text-muted)]"
							/>
							<span class="text-[var(--dash-text)]">{miss}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if matchText.summary}
			<p class="mb-4 text-sm text-[var(--dash-text)]">{matchText.summary}</p>
		{/if}

		{#if matchText.strengths.length > 0}
			<div class="mb-4">
				<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Strengths</p>
				<ul class="space-y-1">
					{#each matchText.strengths as strength, i (i)}
						<li class="flex items-start gap-2 text-sm">
							<FontAwesomeIcon icon={faCheck} class="mt-1 h-3 w-3 flex-shrink-0 text-green-600" />
							<span class="text-[var(--dash-text)]">{strength}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if matchText.gaps.length > 0}
			<div>
				<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">Gaps</p>
				<ul class="space-y-1">
					{#each matchText.gaps as gap, i (i)}
						<li class="flex items-start gap-2 text-sm">
							<FontAwesomeIcon icon={faTimes} class="mt-1 h-3 w-3 flex-shrink-0 text-red-500" />
							<span class="text-[var(--dash-text)]">{gap}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if softMisses.length > 0 || checkMisses.length > 0}
			<!-- Requirements that do not cost score: a plus, one with a way round
				 it, or one the profile cannot answer. Muted on purpose. -->
			<div class="mt-4 space-y-1 text-xs text-[var(--dash-text-muted)]">
				{#each softMisses as miss, i (i)}
					<p>Also asks for: “{miss.text}” {missYours(miss)}</p>
				{/each}
				{#each checkMisses as miss, i (i)}
					<p>
						Check yourself: “{miss.text}” {missYours(miss)}
					</p>
				{/each}
			</div>
		{/if}
	{:else}
		<!-- Not yet matched -->
		<p class="text-sm text-[var(--dash-text-muted)]">
			This job hasn't been scored against your profile yet.
		</p>
	{/if}
</Card>
