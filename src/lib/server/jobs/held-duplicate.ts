/**
 * Is the job being added one the profile already holds?
 *
 * Asked by `/jobs/import/add` before it writes (`add-manual-job.ts`). Its own
 * module because it reads `job-access.ts`, and the writer is imported by
 * paths that have no business loading the visibility rules.
 */

import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { visibleJobsOnly } from '#lib/server/jobs/job-access.ts';
import type { ManualJobInput } from '#lib/server/jobs/add-manual-job.ts';

/** A job the profile already holds that looks like the one being added. */
export interface HeldDuplicate {
	id: number;
	title: string | null;
	company: string | null;
}

/**
 * Lower-cased, with every run of anything but letters and digits made one
 * space, so "Acme Inc." and "acme inc" compare equal. Unicode-aware, so a
 * title in another script does not collapse to nothing.
 */
export function duplicateKey(value: string | null | undefined): string {
	return (value ?? '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/**
 * The job this profile already holds at the same address, or with the same
 * title at the same company, if there is one.
 *
 * Only among the jobs the profile holds (`visibleJobsOnly`): another
 * profile's copy of a posting is not this one's to be told about. A match is
 * a question for the applicant, not a reason to refuse: the same title at
 * the same company can be a second opening, so the add page shows what was
 * found and lets them add it anyway.
 *
 * Title and company both have to be there to compare on: two untitled jobs
 * from the same company are not the same job.
 */
export async function findHeldDuplicate(
	profileId: number,
	job: Pick<ManualJobInput, 'source_url' | 'title' | 'company'>
): Promise<HeldDuplicate | null> {
	const url = job.source_url?.trim() || null;
	const title = duplicateKey(job.title);
	const company = duplicateKey(job.company);
	const byName = title && company;
	if (!url && !byName) return null;

	// The same normalization as duplicateKey, in SQL. `[:alnum:]` is the
	// database's ctype letters and digits: on en_US.utf8 (dev, checked
	// 2026-12-16) "Développeur" keeps its é as JS does. Under a C ctype a
	// non-ASCII title would miss here, which costs a warning, never a job.
	const keyOf = (column: string) =>
		sql.raw(`trim(regexp_replace(lower(coalesce(j.${column}, '')), '[^[:alnum:]]+', ' ', 'g'))`);

	const rows = await queryRawDirect<HeldDuplicate>(sql`
    SELECT j.id, j.title, j.company FROM jobs j
     WHERE (
       ${url ? sql`j.source_url = ${url}` : sql`FALSE`}
       OR ${byName ? sql`(${keyOf('title')} = ${title} AND ${keyOf('company')} = ${company})` : sql`FALSE`}
     )
     ${visibleJobsOnly(profileId)}
     ORDER BY ${url ? sql`(j.source_url = ${url}) DESC,` : sql``} j.id DESC
     LIMIT 1
  `);
	const row = rows[0];
	return row ? { id: Number(row.id), title: row.title, company: row.company } : null;
}
