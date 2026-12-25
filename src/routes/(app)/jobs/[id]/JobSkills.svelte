<script lang="ts">
	// The skills the posting asks for, marked with what the match and the profile
	// say about each.
	import type { PageData } from './$types';
	import Card from '../../components/Card.svelte';
	import AddSkillToProfile from '../components/AddSkillToProfile.svelte';
	import { adjacentFor, provenanceFor } from '#lib/match-provenance.ts';

	let {
		job,
		match,
		profileSkillLevels,
		profileSkillIndex
	}: {
		job: PageData['job'];
		match: PageData['match'];
		profileSkillLevels: PageData['profileSkillLevels'];
		profileSkillIndex: PageData['profileSkillIndex'];
	} = $props();

	// Helper for matched skills highlighting
	const matchedSkillsSet = $derived(
		new Set(Array.isArray(match?.matched_skills) ? match.matched_skills : [])
	);

	function getSkillMatchStrength(skill: string): 'strong' | 'weak' | null {
		if (!matchedSkillsSet.has(skill)) return null;
		const level = profileSkillLevels[skill.toLowerCase()];
		if (level === 'weak') return 'weak';
		return 'strong';
	}

	/**
	 * HOW it matched, which `getSkillMatchStrength` does not answer — that one
	 * reports the applicant's proficiency. Null on every row scored before
	 * `matched_skill_details` existed, and the pills render as they always did.
	 */
	function getSkillVia(skill: string) {
		return provenanceFor(match?.matched_skill_details, skill);
	}

	/** A held skill related to an UNMATCHED one — annotates the gap, never fills it. */
	function getRelatedFrom(skill: string) {
		return adjacentFor(match?.adjacent_skills, skill);
	}

	/**
	 * What the profile holds for this skill, which is not the same question as
	 * whether the match counted it. `matched_skills` is the matcher's output for
	 * one job at one moment, so a skill added since (or one the LLM simply didn't
	 * pick up) reads as missing here while the profile has it all along. Knowing
	 * up front keeps the pill from offering to add a duplicate, and gives it the
	 * row to edit.
	 */
	function getProfileSkill(skill: string) {
		return profileSkillIndex[skill.trim().toLowerCase()] ?? null;
	}
</script>

<!-- Skills -->
{#if (job.skills_required && Array.isArray(job.skills_required) && job.skills_required.length > 0) || (job.skills_preferred && Array.isArray(job.skills_preferred) && job.skills_preferred.length > 0)}
	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Skills</h2>

		{#if job.skills_required && Array.isArray(job.skills_required) && job.skills_required.length > 0}
			<div class="mb-4">
				<p class="mb-2 text-xs font-semibold tracking-wide text-[var(--dash-text-muted)] uppercase">
					Required
				</p>
				<div class="flex flex-wrap gap-2">
					{#each job.skills_required as skill, i (i)}
						{@const via = getSkillVia(skill)}
						<AddSkillToProfile
							{skill}
							strength={getSkillMatchStrength(skill)}
							via={via?.via ?? null}
							from={via?.from ?? null}
							relatedFrom={getRelatedFrom(skill)}
							profileSkill={getProfileSkill(skill)}
							variant="required"
						/>
					{/each}
				</div>
			</div>
		{/if}

		{#if job.skills_preferred && Array.isArray(job.skills_preferred) && job.skills_preferred.length > 0}
			<div>
				<p class="mb-2 text-xs font-semibold tracking-wide text-[var(--dash-text-muted)] uppercase">
					Preferred
				</p>
				<div class="flex flex-wrap gap-2">
					{#each job.skills_preferred as skill, i (i)}
						{@const via = getSkillVia(skill)}
						<AddSkillToProfile
							{skill}
							strength={getSkillMatchStrength(skill)}
							via={via?.via ?? null}
							from={via?.from ?? null}
							relatedFrom={getRelatedFrom(skill)}
							profileSkill={getProfileSkill(skill)}
							variant="preferred"
						/>
					{/each}
				</div>
			</div>
		{/if}
	</Card>
{/if}
