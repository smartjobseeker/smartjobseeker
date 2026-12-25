<script lang="ts">
	// What an expanded card in the list shows of its job: skills and the first lines of
	// the description.
	import type { PageData } from '../$types';
	import SkillPill from './SkillPill.svelte';
	import type { JobList } from '../job-list.svelte';

	let { job, list }: { job: PageData['jobs'][number]; list: JobList } = $props();

	function truncate(text: string | null, maxLength: number): string {
		if (!text) return '';
		if (text.length <= maxLength) return text;
		return text.substring(0, maxLength) + '...';
	}
</script>

<!-- Skills -->
{#if job.skills_required && Array.isArray(job.skills_required) && job.skills_required.length > 0}
	<div class="mt-1">
		<p class="mb-2 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
			Required Skills
		</p>
		<div class="flex flex-wrap gap-1">
			{#each job.skills_required.slice(0, 10) as skill, i (i)}
				{@const via = list.getSkillVia(job.id, skill)}
				<SkillPill
					{skill}
					strength={list.getSkillMatchStrength(job.id, skill)}
					via={via?.via ?? null}
					from={via?.from ?? null}
					relatedFrom={list.getRelatedFrom(job.id, skill)}
					variant="required"
					size="sm"
				/>
			{/each}
			{#if job.skills_required.length > 10}
				<span class="px-2 py-1 text-xs text-[var(--dash-text-muted)]">
					+{job.skills_required.length - 10} more
				</span>
			{/if}
		</div>
	</div>
{/if}

{#if job.skills_preferred && Array.isArray(job.skills_preferred) && job.skills_preferred.length > 0}
	<div class="mt-1">
		<p class="mb-2 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
			Preferred Skills
		</p>
		<div class="flex flex-wrap gap-1">
			{#each job.skills_preferred.slice(0, 10) as skill, i (i)}
				{@const via = list.getSkillVia(job.id, skill)}
				<SkillPill
					{skill}
					strength={list.getSkillMatchStrength(job.id, skill)}
					via={via?.via ?? null}
					from={via?.from ?? null}
					relatedFrom={list.getRelatedFrom(job.id, skill)}
					variant="preferred"
					size="sm"
				/>
			{/each}
			{#if job.skills_preferred.length > 10}
				<span class="px-2 py-1 text-xs text-[var(--dash-text-muted)]">
					+{job.skills_preferred.length - 10} more
				</span>
			{/if}
		</div>
	</div>
{/if}

<!-- Description Preview -->
{#if job.job_description}
	<div class="mt-1">
		<p class="mb-1 text-xs tracking-wide text-[var(--dash-text-secondary)] uppercase">
			Description
		</p>
		<p class="text-sm whitespace-pre-wrap text-[var(--dash-text)]">
			{truncate(job.job_description, 500)}
		</p>
	</div>
{/if}
