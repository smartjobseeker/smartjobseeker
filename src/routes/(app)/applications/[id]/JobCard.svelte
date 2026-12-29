<script lang="ts">
	/*
	 * The job this application is for, beside its status: the facts you look up
	 * before a call, how well it fits, and the ways to the rest. The page's title
	 * already names the job and the company, so this doesn't.
	 *
	 * A job added by hand can be a title and a link and nothing else. That one
	 * gets a prompt for the posting's text, which also fills in everything
	 * above it, instead of a card of blanks.
	 */
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faBriefcase,
		faCheck,
		faExternalLinkAlt,
		faPlus,
		faTriangleExclamation
	} from '@fortawesome/free-solid-svg-icons';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import Card from '../../components/Card.svelte';
	import ScoreBadge from '../../jobs/components/ScoreBadge.svelte';
	import { formatSalaryRange, jobRecruiter, timeAgo } from '#lib/format.ts';
	import { formatDate } from '#lib/format-date.ts';
	import { jobClosing } from '#lib/job-closing.ts';
	import { lacksPosting, linkSite, scoredMatch, skillGlance } from '#lib/job-glance.ts';
	import { missYours } from '#lib/job-requirements.ts';

	let {
		job,
		match,
		thinProfile,
		canEditJob
	}: {
		job: PageData['application']['job'];
		match: PageData['jobMatch'];
		thinProfile: boolean;
		canEditJob: boolean;
	} = $props();

	const list = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);

	let recruiter = $derived(job ? jobRecruiter(job) : null);
	let closing = $derived(job ? jobClosing(job.closes_on) : null);
	let scored = $derived(scoredMatch(match));
	let skills = $derived(skillGlance(job?.skills_required, scored?.matched_skills));
	let hardMisses = $derived(
		(scored?.requirement_misses ?? []).filter((m) => m.severity === 'hard')
	);
	let pills = $derived([
		...list(job?.job_types).map((value) => ({ category: 'job_type' as const, value })),
		...list(job?.work_location).map((value) => ({ category: 'work_location' as const, value })),
		...list(job?.experience_levels).map((value) => ({
			category: 'experience_level' as const,
			value
		}))
	]);
</script>

{#snippet fact(label: string, value: string, note = '', tone = 'text-[var(--dash-text)]')}
	<div class="min-w-0">
		<dt class="text-xs text-[var(--dash-text-muted)]">{label}</dt>
		<dd class="mt-0.5 text-sm font-medium break-words {tone}">
			{value}
			{#if note}
				<span class="block text-xs font-normal text-[var(--dash-text-muted)]">{note}</span>
			{/if}
		</dd>
	</div>
{/snippet}

<!-- A column whose body grows, so the footer stays at the bottom when the row
     stretches this card to the status card's height. -->
<Card padding="lg" class="flex flex-col">
	<div class="mb-5 flex items-center gap-2">
		<FontAwesomeIcon icon={faBriefcase} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
		<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">Job</h2>
	</div>

	{#if job}
		<div class="flex grow flex-col gap-5">
			{#if pills.length > 0}
				<div class="flex flex-wrap gap-2">
					{#each pills as pill, i (i)}
						<CategoryPill category={pill.category} value={pill.value} />
					{/each}
				</div>
			{/if}

			<dl class="grid grid-cols-2 gap-x-6 gap-y-4">
				{#if job.salary_min || job.salary_max}
					{@render fact(
						'Salary',
						formatSalaryRange(
							job.salary_min,
							job.salary_max,
							job.salary_currency,
							job.salary_period
						),
						job.salary_duration_weeks
							? `${job.salary_duration_weeks} week${job.salary_duration_weeks === 1 ? '' : 's'}`
							: ''
					)}
				{/if}
				{#if job.office_location}
					{@render fact('Location', job.office_location)}
				{/if}
				{#if recruiter}
					{@render fact('Recruiter', recruiter)}
				{/if}
				<!-- The day it was added says nothing about how old the posting is. -->
				{#if job.date_posted}
					{@render fact('Posted', timeAgo(job.date_posted), formatDate(job.date_posted))}
				{:else if job.date_created}
					{@render fact('Added', timeAgo(job.date_created), formatDate(job.date_created))}
				{/if}
				{#if closing}
					{@render fact(
						'Deadline',
						closing.text,
						'',
						closing.tone === 'soon'
							? 'text-yellow-600 dark:text-yellow-400'
							: 'text-[var(--dash-text)]'
					)}
				{/if}
				{#if job.job_platform}
					{@render fact('Found on', job.job_platform.name)}
				{:else if job.created_manually}
					{@render fact('Source', 'Added by you')}
				{/if}
			</dl>

			{#if scored || skills.total > 0}
				<div class="space-y-3 border-t border-[var(--dash-border)] pt-5">
					<div class="flex items-center gap-3">
						{#if scored}
							<ScoreBadge score={scored.score} matched size="lg" early={thinProfile} />
						{/if}
						{#if skills.total > 0}
							<div class="min-w-0 flex-1">
								<p class="text-sm font-medium text-[var(--dash-text)]">
									{scored
										? `You have ${skills.matched} of the ${skills.total} required skills`
										: 'Required skills'}
								</p>
								{#if scored}
									<div
										class="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--dash-border)]"
										aria-hidden="true"
									>
										<div
											class="h-full rounded-full bg-[var(--dash-success)]"
											style="width: {(skills.matched / skills.total) * 100}%"
										></div>
									</div>
								{/if}
							</div>
						{/if}
					</div>

					{#if skills.total > 0}
						<ul class="flex flex-wrap gap-1.5">
							{#each skills.shown as skill (skill.name)}
								<li
									class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs {skill.matched
										? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
										: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)]'}"
								>
									{#if skill.matched}
										<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
										<span class="sr-only">You have</span>
									{/if}
									{skill.name}
								</li>
							{/each}
							{#if skills.more > 0}
								<li class="px-1 py-0.5 text-xs text-[var(--dash-text-muted)]">
									+{skills.more} more
								</li>
							{/if}
						</ul>
					{/if}

					{#each hardMisses as miss, i (i)}
						<p class="flex items-start gap-2 text-sm text-[var(--dash-text)]">
							<FontAwesomeIcon
								icon={faTriangleExclamation}
								class="mt-1 h-3 w-3 flex-shrink-0 text-amber-600 dark:text-amber-400"
							/>
							<span>
								“{miss.text}”
								<span class="text-[var(--dash-text-secondary)]">{missYours(miss)}</span>
							</span>
						</p>
					{/each}
				</div>
			{/if}

			{#if job.company_description?.trim()}
				<div class="border-t border-[var(--dash-border)] pt-5">
					<h3 class="text-xs text-[var(--dash-text-muted)]">
						About {job.company || 'the company'}
					</h3>
					<p class="mt-1 line-clamp-3 text-sm leading-relaxed text-[var(--dash-text-secondary)]">
						{job.company_description}
					</p>
				</div>
			{/if}

			{#if lacksPosting(job)}
				<div
					class="flex grow flex-col items-start justify-center gap-3 rounded-lg border border-dashed border-[var(--dash-border)] bg-[var(--dash-bg)] p-5"
				>
					<div>
						<p class="text-sm font-medium text-[var(--dash-text)]">
							The posting's text isn't saved here
						</p>
						{#if canEditJob}
							<p class="mt-1 text-sm leading-relaxed text-[var(--dash-text-secondary)]">
								Paste it on the job page and choose “Save &amp; re-parse”. That fills in the salary,
								location and skills, scores how well you fit, and keeps a copy for when the posting
								goes offline.
							</p>
						{/if}
					</div>
					{#if canEditJob}
						<a
							href={resolve('/(app)/jobs/[id]#description', { id: String(job.id) })}
							class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)] px-3 py-1.5 text-sm font-medium text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary)]/10"
						>
							<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
							Add the posting
						</a>
					{/if}
				</div>
			{/if}
		</div>

		<div
			class="-mx-6 mt-6 -mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--dash-border)] px-6 py-3 text-xs"
		>
			<a
				href={resolve('/(app)/jobs/[id]', { id: String(job.id) })}
				class="inline-flex items-center gap-1.5 text-[var(--dash-primary)] hover:underline"
			>
				View job details
				<FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
			</a>
			{#if job.source_url}
				<ExternalLink
					href={job.source_url}
					target="_blank"
					rel="noopener"
					title={job.source_url}
					class="inline-flex min-w-0 items-center gap-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
				>
					<span class="truncate">Open on {linkSite(job.source_url)}</span>
					<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3 shrink-0" />
				</ExternalLink>
			{/if}
		</div>
	{:else}
		<p class="text-sm text-[var(--dash-text-muted)]">No job linked to this application.</p>
	{/if}
</Card>
