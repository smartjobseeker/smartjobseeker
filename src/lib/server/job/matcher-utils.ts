/**
 * Utility functions for job matching (pure functions + DB helpers)
 */

import { dbDirect as db, eq, and } from '#lib/server/db/index.ts';
import { job_matches } from '#lib/server/db/schema.ts';
import type { Jobs } from '#lib/server/db/schema.ts';

/**
 * Normalize a skill name for deterministic comparison.
 * Lowercases, strips special characters (except +#), and collapses whitespace.
 * e.g. "Git Flow" and "Gitflow" both become "gitflow",
 *      "CI/CD" becomes "cicd", "C++" stays "c++", "C#" stays "c#"
 */
export function normalizeSkill(skill: string): string {
	return skill
		.toLowerCase()
		.replace(/[^a-z0-9+#]/g, '') // keep letters, digits, +, #
		.trim();
}

/**
 * Find deterministic exact matches between profile skills and job skills.
 * Uses normalized comparison so "Git Flow" matches "Gitflow", "Python" matches "python", etc.
 * Returns the original job skill strings for matched skills.
 */
export function findExactSkillMatches(profileSkills: string[], jobSkills: string[]): string[] {
	const profileNormalized = new Set(profileSkills.map(normalizeSkill));
	return jobSkills.filter((jobSkill) => profileNormalized.has(normalizeSkill(jobSkill)));
}

/**
 * Normalize a string for fuzzy comparison: lowercase, strip hyphens/underscores/spaces.
 * e.g. "Full-time" → "fulltime", "full_time" → "fulltime", "On-site" → "onsite"
 */
function normalizeForComparison(s: string): string {
	return s.toLowerCase().replace(/[-_\s]/g, '');
}

/**
 * Check if two arrays have any overlapping elements
 * @param arr1 - First array
 * @param arr2 - Second array
 * @returns True if arrays have at least one common element
 */
export function hasArrayOverlap<T>(
	arr1: T[] | null | undefined,
	arr2: T[] | null | undefined
): boolean {
	if (!arr1 || !arr2 || arr1.length === 0 || arr2.length === 0) {
		return false;
	}
	// Normalized comparison for strings (case + separator insensitive)
	if (typeof arr1[0] === 'string' && typeof arr2[0] === 'string') {
		const set2 = new Set((arr2 as string[]).map((s) => normalizeForComparison(s)));
		return (arr1 as string[]).some((item) => set2.has(normalizeForComparison(item)));
	}
	return arr1.some((item) => arr2.includes(item));
}

/**
 * Check if a job needs re-matching based on its last update timestamp
 * @param profileId - Profile ID
 * @param jobId - Job ID
 * @param job - Anything with the job's date_updated, which is all this reads
 * @returns True if job needs re-matching
 */
export async function needsRematching(
	profileId: number,
	jobId: number,
	job: Pick<Jobs, 'date_updated'>
): Promise<boolean> {
	const existingMatch = await db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, profileId), eq(job_matches.job_id, jobId)),
		columns: {
			job_date_updated_when_matched: true
		}
	});

	if (!existingMatch) {
		return true; // New match
	}

	// Re-match if job was updated after last matching
	if (!existingMatch.job_date_updated_when_matched || !job.date_updated) {
		return true; // Missing timestamps, re-match to be safe
	}

	return new Date(job.date_updated) > new Date(existingMatch.job_date_updated_when_matched);
}
