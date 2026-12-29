<!--
	One application as the pipeline list shows it: title, company and place,
	the job's tags, pay and last activity, and the status widget with the next
	step. Used by Applications and by the dashboard's Active Applications, so
	the shortlist on the dashboard reads the same as the list it links to.

	The card is one link. Anything that acts on the application (the list's
	actions menu) has to sit outside it, so the caller positions that over the
	card; `pr-9` on the title keeps the text clear of it.
-->
<script lang="ts">
	import type { PageData } from '../active/$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBell,
		faBuilding,
		faCalendarCheck,
		faClock,
		faClockRotateLeft,
		faGlobe,
		faHandPointRight,
		faMapMarkerAlt,
		faMoneyBillWave,
		faMugHot
	} from '@fortawesome/free-solid-svg-icons';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import { formatSalaryRange, timeAgo } from '#lib/format.ts';
	import {
		currentRoundIndex,
		formatRoundWhen,
		getStatusDotColor,
		getStatusLabel,
		nextStep,
		stageLabel
	} from '#lib/application-status.ts';
	import { daysIdle, daysQuiet, isFollowUpDue, isIdle } from '#lib/application-ranking.ts';
	import { describeSnooze, isSnoozed } from '#lib/application-snooze.ts';
	import type { TimeFormat } from '#lib/format-date.ts';

	type Application = PageData['applications'][number];

	let {
		app,
		today,
		timeFormat,
		menuSpace = false
	}: {
		app: Application;
		today: string;
		timeFormat: TimeFormat;
		/** Leave room top right for a control the caller lays over the card. */
		menuSpace?: boolean;
	} = $props();

	const job = $derived(app.job);
	const salaryText = $derived.by(() => {
		if (!job) return '';
		const text = formatSalaryRange(
			job.salary_min,
			job.salary_max,
			job.salary_currency,
			job.salary_period
		);
		return text === 'Not specified' ? '' : text;
	});
	const workLocations = $derived(asStringArray(job?.work_location));
	const jobTypes = $derived(asStringArray(job?.job_types));
	const experienceLevels = $derived(asStringArray(job?.experience_levels));
	const followUp = $derived(isFollowUpDue(app, today));
	const stage = $derived(stageLabel(app, today));
	const next = $derived(nextStep(app, today));
	const rounds = $derived(app.status === 'interviewing' ? (app.interview_rounds ?? []) : []);
	const roundAt = $derived(currentRoundIndex(rounds, today));
	const quiet = $derived(daysQuiet(app, today));
	const idle = $derived(isIdle(app, today));
	const snoozed = $derived(isSnoozed(app, today));

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function asStringArray(value: unknown): string[] {
		return Array.isArray(value) ? value : [];
	}
</script>

<a
	href={resolve('/(app)/applications/[id]', { id: String(app.id) })}
	data-app-id={app.id}
	class="block overflow-hidden rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] transition-all hover:border-[var(--dash-primary)] hover:ring-2 hover:ring-[var(--dash-primary)]/20 {snoozed
		? 'opacity-60'
		: ''}"
>
	<div class="p-3 sm:p-4">
		<!-- Title (full width) -->
		<h3
			class="line-clamp-2 text-sm font-medium text-[var(--dash-text)] sm:truncate sm:text-base {menuSpace
				? 'pr-9'
				: ''}"
		>
			{job?.title || 'Unknown Position'}
		</h3>

		{#if snoozed && app.snoozed_until}
			<p class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
				<span
					class="inline-flex items-center gap-1 rounded-full bg-[var(--dash-bg)] px-2 py-0.5 font-medium"
				>
					<FontAwesomeIcon icon={faMugHot} class="h-3 w-3" />
					Snoozed — {describeSnooze(app.snoozed_until, today)}
				</span>
				{#if app.snooze_reason}
					<span class="italic">{app.snooze_reason}</span>
				{/if}
			</p>
		{/if}

		<!-- The nudge. Text only: the button that acts on it is the caller's,
		     outside this link. -->
		{#if idle}
			<p class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
				<span
					class="inline-flex items-center gap-1 rounded-full bg-[var(--dash-bg)] px-2 py-0.5 font-medium"
				>
					<FontAwesomeIcon icon={faClock} class="h-3 w-3" />
					Nothing for {daysIdle(app, today)} days
				</span>
			</p>
		{:else if followUp}
			<p class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
				<span
					class="inline-flex items-center gap-1 rounded-full bg-[var(--dash-warning-light)] px-2 py-0.5 font-medium text-[var(--dash-warning)]"
				>
					<FontAwesomeIcon icon={faBell} class="h-3 w-3" />
					No reply in {quiet} days — worth a nudge
				</span>
			</p>
		{/if}

		<!-- Details + Status widget row -->
		<div class="mt-1 flex items-start gap-3">
			<!-- Details -->
			<div class="min-w-0 flex-1">
				<!-- Company, location, platform -->
				<div
					class="flex flex-wrap items-center gap-2 text-xs text-[var(--dash-text-secondary)] sm:gap-3 sm:text-sm"
				>
					{#if job?.company}
						<span class="flex items-center gap-1">
							<FontAwesomeIcon icon={faBuilding} class="h-3 w-3" />
							<span class="max-w-[120px] truncate sm:max-w-none">{job.company}</span>
						</span>
					{/if}
					{#if job?.office_location}
						<span class="flex items-center gap-1">
							<FontAwesomeIcon icon={faMapMarkerAlt} class="h-3 w-3" />
							<span class="max-w-[100px] truncate sm:max-w-none">
								{job.office_location}
							</span>
						</span>
					{/if}
					{#if job?.job_platform}
						<span class="flex items-center gap-1">
							<FontAwesomeIcon icon={faGlobe} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
							{job.job_platform.name}
						</span>
					{/if}
				</div>

				<!-- Tags: work location, job type, experience level -->
				{#if workLocations.length > 0 || jobTypes.length > 0 || experienceLevels.length > 0}
					<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
						{#each workLocations as loc, i (i)}
							<CategoryPill category="work_location" value={loc} />
						{/each}
						{#each jobTypes as type, i (i)}
							<CategoryPill category="job_type" value={type} />
						{/each}
						{#each experienceLevels as level, i (i)}
							<CategoryPill category="experience_level" value={level} />
						{/each}
					</div>
				{/if}

				<!-- Salary and Date row -->
				<div class="mt-1.5 flex items-center justify-between sm:mt-2">
					<div class="flex flex-wrap items-center gap-2 text-xs sm:gap-4 sm:text-sm">
						{#if salaryText}
							<span class="flex items-center gap-1 text-[var(--dash-success)]">
								<FontAwesomeIcon icon={faMoneyBillWave} class="h-3 w-3" />
								<span class="max-w-[140px] truncate sm:max-w-none">{salaryText}</span>
							</span>
						{/if}
						<!-- Last activity, not the date the row was added: the list is
						     ordered by this, so showing the creation date instead would
						     make the order look arbitrary. The added date moves to the
						     tooltip rather than being dropped. -->
						{#if app.last_activity}
							<span
								class="flex items-center gap-1 text-[var(--dash-text-secondary)]"
								title="Last activity {formatDate(app.last_activity)}{app.date_created
									? ` · added ${formatDate(app.date_created)}`
									: ''}"
							>
								<FontAwesomeIcon icon={faClockRotateLeft} class="h-3 w-3" />
								{timeAgo(app.last_activity)}
								<span class="opacity-50">{formatDate(app.last_activity)}</span>
							</span>
						{/if}
					</div>
				</div>
			</div>

			<!-- Status widget (right side) -->
			<div class="flex-shrink-0 self-center">
				<div
					class="flex flex-col items-center justify-center gap-1 rounded-xl border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2.5"
				>
					<span
						class="text-xs font-semibold tracking-wide uppercase {getStatusDotColor(
							app.status
						)} whitespace-nowrap"
					>
						{getStatusLabel(app.status)}
					</span>
					{#if stage}
						<span class="text-xs whitespace-nowrap text-[var(--dash-text-secondary)] italic">
							{stage}
						</span>
					{/if}
					{#if rounds.length > 0}
						<!-- One dot per round: behind them, where they are, still to come. -->
						<span class="flex items-center gap-1" aria-hidden="true">
							{#each rounds as _round, i (i)}
								<span
									class="h-1.5 w-1.5 rounded-full {i < roundAt
										? 'bg-[var(--dash-primary)]'
										: i === roundAt
											? 'ring-[1.5px] ring-[var(--dash-primary)]'
											: 'bg-[var(--dash-border)]'}"
								></span>
							{/each}
						</span>
					{/if}
					{#if next}
						{@const scheduled = !!next.date}
						<span
							class="flex items-center gap-1 text-xs font-medium whitespace-nowrap {next.waiting
								? 'text-[var(--dash-text-muted)]'
								: scheduled
									? 'text-[var(--dash-success)]'
									: 'text-[var(--dash-primary)]'}"
						>
							{#key next.label}
								<FontAwesomeIcon
									icon={next.waiting ? faClock : scheduled ? faCalendarCheck : faHandPointRight}
									class="h-3 w-3"
								/>
							{/key}
							{scheduled ? formatRoundWhen(next.date, next.time, timeFormat) : next.label}
						</span>
					{/if}
				</div>
			</div>
		</div>
	</div>
</a>
