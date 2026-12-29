<script lang="ts">
	/*
	 * The name of the job this application is for, with the short facts you look
	 * up before a call. What the job is about is on its card (JobCard.svelte).
	 */
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBuilding,
		faCalendar,
		faGlobe,
		faHourglassHalf,
		faMapMarkerAlt,
		faMoneyBillWave,
		faUser,
		type IconDefinition
	} from '@fortawesome/free-solid-svg-icons';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import { formatSalaryRange, jobRecruiter, timeAgo } from '#lib/format.ts';
	import { formatDate } from '#lib/format-date.ts';
	import { jobClosing } from '#lib/job-closing.ts';

	let { job }: { job: PageData['application']['job'] } = $props();

	const list = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);

	let recruiter = $derived(job ? jobRecruiter(job) : null);
	let closing = $derived(job ? jobClosing(job.closes_on) : null);
	let pills = $derived([
		...list(job?.job_types).map((value) => ({ category: 'job_type' as const, value })),
		...list(job?.work_location).map((value) => ({ category: 'work_location' as const, value })),
		...list(job?.experience_levels).map((value) => ({
			category: 'experience_level' as const,
			value
		}))
	]);
</script>

{#snippet fact(icon: IconDefinition, label: string, value: string, title = '', tone = '')}
	<li class="inline-flex min-w-0 items-center gap-1.5 {tone}" title={title || undefined}>
		<FontAwesomeIcon {icon} class="h-3.5 w-3.5 shrink-0 text-[var(--dash-text-muted)]" />
		<span class="sr-only">{label}:</span>
		<span class="min-w-0 break-words">{value}</span>
	</li>
{/snippet}

<div>
	<h2 class="text-2xl font-bold text-[var(--dash-text)]">
		{job?.title || 'Untitled Position'}
	</h2>
	{#if job?.company}
		<p class="mt-1 flex items-center gap-1.5 text-base text-[var(--dash-text-secondary)]">
			<FontAwesomeIcon icon={faBuilding} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
			{job.company}
		</p>
	{/if}

	{#if job}
		<ul
			class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--dash-text-secondary)]"
		>
			{#if job.salary_min || job.salary_max}
				{@render fact(
					faMoneyBillWave,
					'Salary',
					formatSalaryRange(
						job.salary_min,
						job.salary_max,
						job.salary_currency,
						job.salary_period
					) +
						(job.salary_duration_weeks
							? ` (${job.salary_duration_weeks} week${job.salary_duration_weeks === 1 ? '' : 's'})`
							: '')
				)}
			{/if}
			{#if job.office_location}
				{@render fact(faMapMarkerAlt, 'Location', job.office_location)}
			{/if}
			{#if recruiter}
				{@render fact(faUser, 'Recruiter', recruiter)}
			{/if}
			<!-- The day it was added says nothing about how old the posting is. -->
			{#if job.date_posted}
				{@render fact(
					faCalendar,
					'Date',
					`Posted ${timeAgo(job.date_posted)}`,
					formatDate(job.date_posted)
				)}
			{:else if job.date_created}
				{@render fact(
					faCalendar,
					'Date',
					`Added ${timeAgo(job.date_created)}`,
					formatDate(job.date_created)
				)}
			{/if}
			{#if closing}
				{@render fact(
					faHourglassHalf,
					'Deadline',
					closing.text,
					'',
					closing.tone === 'soon' ? 'font-medium text-yellow-600 dark:text-yellow-400' : ''
				)}
			{/if}
			{#if job.job_platform}
				{@render fact(faGlobe, 'Found on', job.job_platform.name)}
			{:else if job.created_manually}
				{@render fact(faGlobe, 'Source', 'Added by hand')}
			{/if}
		</ul>
	{/if}

	{#if pills.length > 0}
		<div class="mt-3 flex flex-wrap gap-2">
			{#each pills as pill, i (i)}
				<CategoryPill category={pill.category} value={pill.value} />
			{/each}
		</div>
	{/if}
</div>
