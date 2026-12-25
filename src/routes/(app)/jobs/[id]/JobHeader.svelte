<script lang="ts">
	// The job's first card: score, title, details and the buttons under them. A job
	// added by hand can be edited here, as one form.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBuilding,
		faCalendar,
		faHourglassHalf,
		faExternalLinkAlt,
		faGlobe,
		faMapMarkerAlt,
		faMoneyBillWave,
		faPenToSquare,
		faPlus,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import ScoreBadge from '../components/ScoreBadge.svelte';
	import Card from '../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import JobFieldsForm, {
		emptyJobFields,
		type JobFields
	} from '../../components/JobFieldsForm.svelte';
	import { formatJobStatus, formatSalaryRange, jobRecruiter, timeAgo } from '#lib/format.ts';
	import {
		normalizeSalaryPeriod,
		projectToHourly,
		formatCurrency
	} from '#lib/salary/conversion.ts';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import { formatDateLong } from '#lib/format-date.ts';
	import { jobClosing } from '#lib/job-closing.ts';
	import JobActions from './JobActions.svelte';

	let {
		job,
		match,
		jobStatus,
		isSaved,
		canEditContent,
		thinProfile,
		existingApplication
	}: {
		job: PageData['job'];
		match: PageData['match'];
		jobStatus: PageData['jobStatus'];
		isSaved: boolean;
		canEditContent: PageData['canEditContent'];
		thinProfile: PageData['thinProfile'];
		existingApplication: PageData['existingApplication'];
	} = $props();

	let closing = $derived(jobClosing(job.closes_on));
	let recruiter = $derived(jobRecruiter(job));

	// Header-card editing (manually-created jobs only). One mode for the whole
	// block rather than a pencil per row: salary is four correlated inputs that
	// make no sense apart, and — the deciding reason — an empty field renders
	// nothing in view mode, so per-field editing gives you nothing to click to
	// *add* a missing company.
	let isEditingDetails = $state(false);
	let isSavingDetails = $state(false);
	let detailsError = $state('');
	// Filled by startEditingDetails() every time the form opens, so it always
	// reflects the row as last saved rather than as first rendered.
	let detailsFields = $state<JobFields>(emptyJobFields());

	/** Snapshot the job's current values into form strings. */
	function fieldsFromJob(): JobFields {
		const str = (v: string | number | null | undefined) => (v == null ? '' : String(v));
		const list = (v: unknown) => (Array.isArray(v) ? ([...v] as string[]) : []);
		return {
			title: str(job.title),
			company: str(job.company),
			job_poster: str(job.job_poster),
			office_location: str(job.office_location),
			source_url: str(job.source_url),
			// `date_posted` is a Drizzle date() column in string mode, so it already
			// arrives as the YYYY-MM-DD that <input type="date"> wants.
			date_posted: str(job.date_posted),
			closes_on: str(job.closes_on),
			salary_min: str(job.salary_min),
			salary_max: str(job.salary_max),
			salary_currency: str(job.salary_currency),
			// Through the normalizer, so a stored alias ("yearly") still selects its
			// canonical <option> instead of showing a blank dropdown.
			salary_period: str(normalizeSalaryPeriod(job.salary_period)),
			work_location: list(job.work_location),
			job_types: list(job.job_types),
			experience_levels: list(job.experience_levels)
		};
	}

	function startEditingDetails() {
		detailsFields = fieldsFromJob();
		detailsError = '';
		isEditingDetails = true;
	}

	/** Whether the details list has anything in it beyond the always-on date. */
	let hasDetailRows = $derived(
		!!(
			job.company ||
			job.office_location ||
			job.salary_min ||
			job.salary_max ||
			job.job_poster ||
			job.job_platform ||
			job.source_url
		)
	);

	function formatDate(date: Date | string | null): string {
		return formatDateLong(date);
	}

	// formatSalary delegates to shared utility
	const formatSalary = formatSalaryRange;
</script>

<!-- Job Header Card -->
<Card padding="lg">
	<!-- Score badge (floated) -->
	<div class="float-right mb-2 ml-4">
		<ScoreBadge score={match?.score ?? null} matched={!!match} size="xl" early={thinProfile} />
	</div>

	<!-- Header fields: view, or the whole block as one form -->
	{#if isEditingDetails}
		<form
			method="POST"
			action="?/updateDetails"
			use:enhance={() => {
				isSavingDetails = true;
				detailsError = '';
				return async ({ result, update }) => {
					isSavingDetails = false;
					if (result.type === 'failure') {
						detailsError = (result.data as { error?: string })?.error || 'Save failed';
						return;
					}
					// The saved row can differ from what was typed — a bare
					// "Remote" in the location box moves to the work arrangement,
					// the platform is re-resolved from the URL, salary period is
					// canonicalized. Take the reloaded row rather than guessing at
					// those locally: `job` follows `data` once update() lands it.
					// `reset: false` keeps the form's bound values from being wiped
					// on the way out.
					await update({ reset: false });
					isEditingDetails = false;
				};
			}}
		>
			<JobFieldsForm
				bind:fields={detailsFields}
				layout="flat"
				idPrefix="jd"
				titleSize="heading"
				disabled={isSavingDetails}
				datePostedHint="Empty shows the date the job was added instead."
			/>

			{#if detailsError}
				<p class="mt-3 text-sm text-red-500">{detailsError}</p>
			{/if}

			<div class="mt-5 flex flex-wrap items-center gap-2">
				<button
					type="submit"
					disabled={isSavingDetails}
					class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
				>
					{#if isSavingDetails}
						<Spinner size="w-4 h-4" />
					{/if}
					Save
				</button>

				<button
					type="button"
					disabled={isSavingDetails}
					onclick={() => (isEditingDetails = false)}
					class="rounded-lg px-4 py-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
				>
					Cancel
				</button>
			</div>
		</form>
	{:else}
		<!-- Title -->
		<div class="flex items-start justify-between gap-4">
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">
				{job.title || 'Untitled Job'}
			</h1>
			{#if canEditContent}
				<button
					type="button"
					onclick={startEditingDetails}
					class="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={faPenToSquare} class="h-3.5 w-3.5" />
					Edit
				</button>
			{/if}
		</div>

		<!-- Tags (status, job types, work location) -->
		<div class="mt-3 flex flex-wrap gap-2">
			{#if job.status !== 'hiring'}
				<span
					class="rounded-full bg-[var(--dash-bg)] px-3 py-1 text-xs text-[var(--dash-text-muted)]"
				>
					{formatJobStatus(job.status)}
				</span>
			{/if}
			{#if job.job_types && Array.isArray(job.job_types)}
				{#each job.job_types as type, i (i)}
					<CategoryPill category="job_type" value={type} />
				{/each}
			{/if}
			{#if job.work_location && Array.isArray(job.work_location)}
				{#each job.work_location as loc, i (i)}
					<CategoryPill category="work_location" value={loc} />
				{/each}
			{/if}
			{#if job.experience_levels && Array.isArray(job.experience_levels)}
				{#each job.experience_levels as level, i (i)}
					<CategoryPill category="experience_level" value={level} />
				{/each}
			{/if}
		</div>

		<!-- Details -->
		<div class="mt-4 mb-1 flex flex-col gap-2 text-sm">
			{#if job.company}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon icon={faBuilding} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
					<span class="text-[var(--dash-text-muted)]">Company</span>
					<span class="text-[var(--dash-text)]">{job.company}</span>
				</div>
			{/if}
			{#if recruiter}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon icon={faUser} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
					<span class="text-[var(--dash-text-muted)]">Recruiter</span>
					<span class="text-[var(--dash-text)]">{recruiter}</span>
				</div>
			{/if}
			{#if job.office_location}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon
						icon={faMapMarkerAlt}
						class="h-3.5 w-3.5 text-[var(--dash-text-muted)]"
					/>
					<span class="text-[var(--dash-text-muted)]">Location</span>
					<span class="text-[var(--dash-text)]">{job.office_location}</span>
				</div>
			{/if}
			{#if job.salary_min || job.salary_max}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon
						icon={faMoneyBillWave}
						class="h-3.5 w-3.5 text-[var(--dash-text-muted)]"
					/>
					<span class="text-[var(--dash-text-muted)]">Salary</span>
					<span class="text-[var(--dash-text)]">
						{formatSalary(job.salary_min, job.salary_max, job.salary_currency, job.salary_period)}
						{#if job.salary_duration_weeks}
							<span class="text-[var(--dash-text-secondary)]">
								({job.salary_duration_weeks} week{job.salary_duration_weeks === 1 ? '' : 's'})
							</span>
						{/if}
					</span>
					{#if normalizeSalaryPeriod(job.salary_period) === 'project' && job.salary_duration_weeks && job.salary_min}
						<span class="text-xs text-[var(--dash-text-muted)]">
							≈ {formatCurrency(
								Math.round(projectToHourly(job.salary_min, job.salary_duration_weeks)),
								job.salary_currency || 'USD'
							)}/hr
						</span>
					{/if}
				</div>
			{/if}
			<div class="flex items-center gap-1.5">
				<FontAwesomeIcon icon={faCalendar} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
				<span class="text-[var(--dash-text-muted)]">Posted</span>
				<span class="text-[var(--dash-text)]">
					{timeAgo(job.date_posted || job.date_created)}
				</span>
				<span class="text-[var(--dash-text-muted)]/50">
					{formatDate(job.date_posted || job.date_created)}
				</span>
			</div>
			{#if closing}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon
						icon={faHourglassHalf}
						class="h-3.5 w-3.5 text-[var(--dash-text-muted)]"
					/>
					<span
						class={closing.tone === 'soon'
							? 'font-medium text-yellow-600 dark:text-yellow-400'
							: 'text-[var(--dash-text)]'}
					>
						{closing.text}
					</span>
				</div>
			{/if}
			{#if job.job_platform}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon icon={faGlobe} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
					<span class="text-[var(--dash-text-muted)]">Platform</span>
					<span class="text-[var(--dash-text)]">{job.job_platform.name}</span>
				</div>
			{/if}
			{#if job.source_url}
				<div class="flex items-center gap-1.5">
					<FontAwesomeIcon
						icon={faExternalLinkAlt}
						class="h-3.5 w-3.5 text-[var(--dash-text-muted)]"
					/>
					<span class="text-[var(--dash-text-muted)]">Source</span>
					<ExternalLink
						href={job.source_url}
						target="_blank"
						rel="noopener"
						class="truncate text-[var(--dash-primary)] transition-colors hover:text-[var(--dash-primary-hover)]"
					>
						{job.source_url.replace(/^https?:\/\/(?:www\.)?/, '')}
					</ExternalLink>
				</div>
			{/if}

			<!-- Empty fields render nothing above, so a job with only its date
                 would otherwise show no way in. -->
			{#if canEditContent && !hasDetailRows}
				<button
					type="button"
					onclick={startEditingDetails}
					class="flex items-center gap-1.5 self-start text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
				>
					<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
					Add the company, location and salary
				</button>
			{/if}
		</div>
	{/if}

	<JobActions {jobStatus} {isSaved} {existingApplication} />
</Card>
