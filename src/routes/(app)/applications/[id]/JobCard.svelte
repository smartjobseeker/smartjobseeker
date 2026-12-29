<script lang="ts">
	/*
	 * The job this application is for, beside its status: a quick reminder of
	 * what it was about, and the ways to the rest. Its name and the short facts
	 * are at the top of the page (JobHeading.svelte). The match score is left
	 * out: that stops mattering once you apply (job-glance.ts).
	 *
	 * A job added by hand can be a title and a link and nothing else. That one
	 * gets a prompt for the posting's text, which also fills in the
	 * facts at the top, instead of an empty card.
	 */
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faBriefcase,
		faCheck,
		faExternalLinkAlt,
		faPlus
	} from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import Card from '../../components/Card.svelte';
	import { lacksPosting, linkSite, roleExcerpt, skillGlance } from '#lib/job-glance.ts';

	let {
		job,
		matchedSkills,
		canEditJob
	}: {
		job: PageData['application']['job'];
		matchedSkills: PageData['matchedSkills'];
		canEditJob: boolean;
	} = $props();

	let role = $derived(roleExcerpt(job?.job_description, job?.company_description));
	let skills = $derived(skillGlance(job?.skills_required, matchedSkills));
</script>

<!-- A column whose body grows, so the footer stays at the bottom when the row
     stretches this card to the status card's height. -->
<Card padding="lg" class="flex flex-col">
	<div class="mb-5 flex items-center gap-2">
		<FontAwesomeIcon icon={faBriefcase} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
		<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">Job</h2>
	</div>

	{#if job}
		<div class="flex grow flex-col gap-5">
			{#if role}
				<div>
					<h3 class="text-xs text-[var(--dash-text-muted)]">From the posting</h3>
					<p class="mt-1 line-clamp-5 text-sm leading-relaxed text-[var(--dash-text)]">{role}</p>
				</div>
			{/if}

			{#if job.company_description?.trim()}
				<div>
					<h3 class="text-xs text-[var(--dash-text-muted)]">
						About {job.company || 'the company'}
					</h3>
					<p class="mt-1 line-clamp-3 text-sm leading-relaxed text-[var(--dash-text-secondary)]">
						{job.company_description}
					</p>
				</div>
			{/if}

			{#if skills.shown.length > 0}
				<div>
					<h3 class="text-xs text-[var(--dash-text-muted)]">Skills they ask for</h3>
					<ul class="mt-2 flex flex-wrap gap-1.5">
						{#each skills.shown as skill (skill.name)}
							<li
								class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs {skill.matched
									? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
									: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)]'}"
								title={skill.matched ? 'On your profile' : undefined}
							>
								{#if skill.matched}
									<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
									<span class="sr-only">On your profile:</span>
								{/if}
								{skill.name}
							</li>
						{/each}
						{#if skills.more > 0}
							<li class="px-1 py-0.5 text-xs text-[var(--dash-text-muted)]">+{skills.more} more</li>
						{/if}
					</ul>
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
								location and skills, and keeps a copy for when the posting goes offline.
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
			{:else if !role && !job.company_description?.trim() && skills.shown.length === 0}
				<p class="text-sm text-[var(--dash-text-muted)]">
					There is no short description to show. The full posting is on the job page.
				</p>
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
