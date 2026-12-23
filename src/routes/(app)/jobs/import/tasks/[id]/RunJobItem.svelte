<script lang="ts">
	// One job of a run: what the import made of it, opening to the posting itself.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import ScoreBadge from '../../../components/ScoreBadge.svelte';
	import SkillPill from '../../../components/SkillPill.svelte';
	import { resolve } from '$app/paths';
	import { adjacentFor, provenanceFor } from '#lib/match-provenance.ts';
	import { timeAgo } from '#lib/format.ts';
	import { formatMonthDay } from '#lib/format-date.ts';
	import {
		formatSalary,
		truncateText,
		getItemStatusBg,
		type RunItem,
		type Run
	} from './run-format';
	import type { PageData } from './$types';
	import {
		faBuilding,
		faCalendar,
		faCheck,
		faChevronRight,
		faClock,
		faExternalLinkAlt,
		faEye,
		faForward,
		faGlobe,
		faMapMarkerAlt,
		faMoneyBillWave,
		faSync,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';

	let {
		item,
		run,
		expanded,
		ontoggle,
		profileSkillLevels
	}: {
		item: RunItem;
		run: Run;
		expanded: boolean;
		ontoggle: () => void;
		profileSkillLevels: PageData['profileSkillLevels'];
	} = $props();

	const jobData = $derived(item.job);
	const workLocs = $derived(Array.isArray(jobData?.work_location) ? jobData.work_location : []);
	const jobTyps = $derived(Array.isArray(jobData?.job_types) ? jobData.job_types : []);
	const expLvls = $derived(
		Array.isArray(jobData?.experience_levels) ? jobData.experience_levels : []
	);
	const salaryText = $derived(
		jobData
			? formatSalary(
					jobData.salary_min,
					jobData.salary_max,
					jobData.salary_currency,
					jobData.salary_period
				)
			: ''
	);
	const datePosted = $derived(jobData?.date_posted || jobData?.date_created);

	/**
	 * Strong = matched + user is proficient/expert; weak = matched + user is
	 * beginner/intermediate; null = not matched. Mirrors the job-detail page so
	 * SkillPill renders the same tiers in both places.
	 */
	function getSkillMatchStrength(skill: string, matchedSet: Set<string>): 'strong' | 'weak' | null {
		if (!matchedSet.has(skill)) return null;
		const level = profileSkillLevels[skill.toLowerCase()];
		return level === 'weak' ? 'weak' : 'strong';
	}
</script>

<div
	data-item-status={item.status}
	class={`${getItemStatusBg(item.status, item.was_created, run.settings?.skip_existing)} ${
		expanded ? 'border-l-2 border-l-[var(--dash-primary)]' : ''
	}`}
>
	<!-- Item header (clickable for completed items with job details) -->
	<button
		type="button"
		onclick={() => item.job && ontoggle()}
		class={`relative flex w-full gap-2 py-2 pr-3 pl-2 text-left transition-all ${
			item.job ? 'cursor-pointer hover:bg-black/5 dark:hover:bg-white/5' : 'cursor-default'
		}`}
		disabled={!item.job}
	>
		<!-- Left: position number -->
		<span class="w-4 shrink-0 pt-0.5 text-center text-xs text-[var(--dash-text-muted)]">
			{item.position}
		</span>

		<!-- Score badge (desktop): on the left, between # and title.
                       On mobile we render it on the right of the row instead
                       so the title gets full width — same pattern as JobCard. -->
		{#if item.job_id && item.status === 'completed'}
			<div class="hidden shrink-0 self-center md:flex">
				<ScoreBadge score={item.match?.score ?? null} matched={!!item.match} size="sm" />
			</div>
		{/if}

		<!-- Content: title, details, and pill -->
		<div class="min-w-0 flex-1">
			<!-- Title row with chevron -->
			<div class="flex items-start gap-2">
				<div class="min-w-0 flex-1">
					{#if item.job_id && item.status === 'completed'}
						<span class="text-sm font-medium text-[var(--dash-primary)]">
							{item.job?.title || item.title || 'Untitled'}
						</span>
					{:else}
						<span class="text-sm font-medium text-[var(--dash-text)]">
							{item.title || 'Untitled'}
						</span>
					{/if}
				</div>
				{#if item.job}
					<span
						class="inline-block shrink-0 transition-transform duration-200 {expanded
							? 'rotate-90'
							: ''} mt-0.5 text-[var(--dash-text-muted)]"
					>
						<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3" />
					</span>
				{/if}
			</div>
			<!-- Details left, pill right — flex-wrap so pill stays bottom-right -->
			<div class="mt-1 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
				<div class="flex min-w-0 flex-1 flex-col gap-0.5">
					{#if jobData?.company || item.company || jobData?.office_location || item.location || jobData?.job_platform}
						<div
							class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--dash-text-secondary)]"
						>
							{#if jobData?.company || item.company}
								<span class="flex items-center gap-1">
									<FontAwesomeIcon icon={faBuilding} class="h-3 w-3" />
									{jobData?.company || item.company}
								</span>
							{/if}
							{#if jobData?.office_location || item.location}
								<span class="flex items-center gap-1">
									<FontAwesomeIcon icon={faMapMarkerAlt} class="h-3 w-3" />
									{jobData?.office_location || item.location}
								</span>
							{/if}
							{#if jobData?.job_platform}
								<span class="flex items-center gap-1">
									<FontAwesomeIcon icon={faGlobe} class="h-3 w-3 text-[var(--dash-text-muted)]" />
									{jobData.job_platform.name}
								</span>
							{/if}
						</div>
					{/if}
					{#if workLocs.length > 0 || jobTyps.length > 0 || expLvls.length > 0}
						<div class="mt-0.5 flex flex-wrap items-center gap-1.5">
							{#each workLocs as loc, i (i)}
								<CategoryPill category="work_location" value={loc} />
							{/each}
							{#each jobTyps as type, i (i)}
								<CategoryPill category="job_type" value={type} />
							{/each}
							{#each expLvls as level, i (i)}
								<CategoryPill category="experience_level" value={level} />
							{/each}
						</div>
					{/if}
					{#if salaryText || datePosted}
						<div
							class="mt-1.5 flex flex-wrap items-center gap-2 text-xs sm:mt-2 sm:gap-4 sm:text-sm"
						>
							{#if salaryText}
								<span class="flex items-center gap-1 text-[var(--dash-success)]">
									<FontAwesomeIcon icon={faMoneyBillWave} class="h-3 w-3" />
									<span class="max-w-[140px] truncate sm:max-w-none">
										{salaryText}
									</span>
								</span>
							{/if}
							{#if datePosted}
								<span class="flex items-center gap-1 text-[var(--dash-text-secondary)]">
									<FontAwesomeIcon icon={faCalendar} class="h-3 w-3" />
									{timeAgo(datePosted)}
									<span class="opacity-50">
										{formatMonthDay(datePosted, { fallback: '' })}
									</span>
								</span>
							{/if}
						</div>
					{/if}
				</div>
				<!-- Right column: mobile score above status pill,
                           desktop just the pill (score lives on the left).
                           Stacked so they share the right edge with the
                           chevron above (in the title row). -->
				<div class="ml-auto flex shrink-0 flex-col items-end gap-2">
					{#if item.job_id && item.status === 'completed'}
						<div class="md:hidden">
							<ScoreBadge score={item.match?.score ?? null} matched={!!item.match} size="sm" />
						</div>
					{/if}
					<span
						class="
                            inline-flex max-w-32 items-center gap-1 truncate rounded px-1.5 py-0.5 text-xs {item.status ===
							'completed' && item.was_created === true
							? 'bg-[var(--dash-success)] text-white'
							: item.status === 'completed' &&
								  item.was_created === false &&
								  run.settings?.skip_existing
								? 'bg-slate-500 text-white'
								: item.status === 'completed'
									? 'bg-[var(--dash-success)]/70 text-white'
									: item.status === 'processing'
										? 'bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'
										: item.status === 'skipped'
											? 'bg-amber-600 text-white'
											: item.status === 'error'
												? 'bg-red-600 text-white'
												: 'bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}
                          "
					>
						{#if item.status === 'completed' && item.was_created === false && run.settings?.skip_existing}
							<FontAwesomeIcon icon={faForward} class="h-2.5 w-2.5 shrink-0" />
							duplicate
						{:else if item.status === 'completed'}
							<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5 shrink-0" />
							{item.was_created === true ? 'new' : item.was_created === false ? 'updated' : ''}
						{:else if item.status === 'processing'}
							<FontAwesomeIcon icon={faSync} class="h-2.5 w-2.5 shrink-0 animate-spin" />
						{:else if item.status === 'skipped'}
							<FontAwesomeIcon icon={faForward} class="h-2.5 w-2.5 shrink-0" />
							{item.status_message || 'skipped'}
						{:else if item.status === 'error'}
							<FontAwesomeIcon icon={faTimes} class="h-2.5 w-2.5 shrink-0" />
							{item.status_message || 'error'}
						{:else}
							<FontAwesomeIcon icon={faClock} class="h-2.5 w-2.5 shrink-0" />
						{/if}
					</span>
				</div>
			</div>
		</div>
	</button>

	<!-- Source link for items without a job row (skipped/error)
                     so the user can still inspect what the scraper saw. -->
	{#if !item.job && item.source_url}
		<ExternalLink
			href={item.source_url}
			target="_blank"
			rel="noopener"
			class="-mt-1 block truncate pr-3 pb-2 pl-8 text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faExternalLinkAlt} class="mr-1 h-3 w-3" />
			{item.source_url}
		</ExternalLink>
	{/if}

	<!-- Expanded job details -->
	{#if expanded && item.job}
		{@const job = item.job}
		{@const matchedSkillsSet = new Set(
			Array.isArray(item.match?.matched_skills) ? item.match.matched_skills : []
		)}
		<div
			class="space-y-3 border-t border-[var(--dash-border)] p-3 sm:p-4 {getItemStatusBg(
				item.status,
				item.was_created,
				run.settings?.skip_existing
			)}"
		>
			<!-- Skills -->
			{#if job.skills_required && Array.isArray(job.skills_required) && job.skills_required.length > 0}
				<div>
					<p class="mb-2 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
						Required Skills
					</p>
					<div class="flex flex-wrap gap-1">
						{#each job.skills_required.slice(0, 12) as skill, i (i)}
							{@const via = provenanceFor(item.match?.matched_skill_details, skill)}
							<SkillPill
								{skill}
								strength={getSkillMatchStrength(skill, matchedSkillsSet)}
								via={via?.via ?? null}
								from={via?.from ?? null}
								relatedFrom={adjacentFor(item.match?.adjacent_skills, skill)}
								variant="required"
								size="sm"
							/>
						{/each}
						{#if job.skills_required.length > 12}
							<span class="px-2 py-1 text-xs text-[var(--dash-text-muted)]">
								+{job.skills_required.length - 12} more
							</span>
						{/if}
					</div>
				</div>
			{/if}

			{#if job.skills_preferred && Array.isArray(job.skills_preferred) && job.skills_preferred.length > 0}
				<div>
					<p class="mb-2 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
						Preferred Skills
					</p>
					<div class="flex flex-wrap gap-1">
						{#each job.skills_preferred.slice(0, 12) as skill, i (i)}
							{@const via = provenanceFor(item.match?.matched_skill_details, skill)}
							<SkillPill
								{skill}
								strength={getSkillMatchStrength(skill, matchedSkillsSet)}
								via={via?.via ?? null}
								from={via?.from ?? null}
								relatedFrom={adjacentFor(item.match?.adjacent_skills, skill)}
								variant="preferred"
								size="sm"
							/>
						{/each}
						{#if job.skills_preferred.length > 12}
							<span class="px-2 py-1 text-xs text-[var(--dash-text-muted)]">
								+{job.skills_preferred.length - 12} more
							</span>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Description Preview -->
			{#if job.job_description}
				<div>
					<p class="mb-1 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
						Description
					</p>
					<p class="text-sm whitespace-pre-wrap text-[var(--dash-text)]">
						{truncateText(job.job_description, 300)}
					</p>
				</div>
			{/if}

			<!-- Footer with links -->
			<div
				class="flex items-center gap-4 border-t border-[var(--dash-border)] pt-2 text-xs text-[var(--dash-text-muted)]"
			>
				<a
					href={resolve('/(app)/jobs/[id]', { id: String(job.id) })}
					class="flex items-center gap-1 text-[var(--dash-primary)] hover:underline"
				>
					<FontAwesomeIcon icon={faEye} class="h-3 w-3" />
					View details
				</a>
				{#if job.source_url}
					<ExternalLink
						href={job.source_url}
						target="_blank"
						rel="noopener"
						class="flex items-center gap-1 hover:text-[var(--dash-primary)]"
					>
						<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
						Source
					</ExternalLink>
				{/if}
			</div>
		</div>
	{/if}
</div>
