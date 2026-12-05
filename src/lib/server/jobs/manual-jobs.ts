/**
 * Hand-entered jobs belong to whoever entered them.
 *
 * `jobs` is one pool: a posting imported from a job board is the same row for
 * everyone it matches, which is right for something a board already shows the
 * world. A job someone typed or pasted in is not that. It can be a role a
 * recruiter described in confidence, a lead from their own network, or a note
 * to themselves, and it sat in the same pool under the same rules: any
 * account could open it by its number, the matcher scored it for other
 * profiles and listed it among their matches, and nothing ever deleted it,
 * not even the erasure of the account that wrote it.
 *
 * The rule here: a hand-entered job is its holders' alone. Holders are the
 * profiles with a `job_importers` row for it (entering a job makes one) and
 * the profiles that applied to it. This module answers the three questions
 * that follow from that: may this account see it, which jobs does only this
 * profile hold, and delete the ones nobody holds any more.
 *
 * The matcher's side of the rule is in the cloud tree (`job/matcher.ts`) and
 * in `job/match-counts.ts`, as one extra condition on the candidate query.
 */

import { inArray, sql } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect } from '#lib/server/db/index.ts';
import { jobs } from '#lib/server/db/schema.ts';

/**
 * The condition every query over the pool carries: a hand-entered job only
 * where this profile holds it. For a query that already left-joins
 * `job_importers ji` on this profile, as the matcher and the lists do, so
 * "holds it" is "that join found a row".
 */
export const OWN_MANUAL_JOBS_ONLY = sql`AND (NOT j.created_manually OR ji.id IS NOT NULL)`;

/** The same condition for a query with no such join. */
export function ownManualJobsOnly(profileId: number) {
	return sql`AND (NOT j.created_manually OR EXISTS (
    SELECT 1 FROM job_importers held WHERE held.job_id = j.id AND held.profile_id = ${profileId}
  ))`;
}

/**
 * Whether an account may see a hand-entered job: one of its profiles entered
 * it or applied to it. Asked of the account, not the selected profile, so
 * switching profiles does not hide a job from the person who wrote it.
 */
export async function holdsManualJob(jobId: number, userId: string): Promise<boolean> {
	const rows = await queryRawDirect<{ held: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM job_importers i
        JOIN profiles p ON p.id = i.profile_id
       WHERE i.job_id = ${jobId} AND p.user_id = ${userId}
    ) OR EXISTS (
      SELECT 1 FROM applications a
        JOIN profiles p ON p.id = a.profile_id
       WHERE a.job_id = ${jobId} AND p.user_id = ${userId}
    ) AS held
  `);
	return rows[0]?.held === true;
}

/**
 * The hand-entered jobs only this profile holds: nobody else entered them and
 * nobody else applied. Read before the profile is deleted, since the delete
 * takes the rows that say so with it.
 */
export async function soleManualJobIds(profileId: number): Promise<number[]> {
	const rows = await queryRawDirect<{ id: number }>(sql`
    SELECT j.id FROM jobs j
     WHERE j.created_manually
       AND (
         EXISTS (SELECT 1 FROM job_importers i WHERE i.job_id = j.id AND i.profile_id = ${profileId})
         OR EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.profile_id = ${profileId})
       )
       AND NOT EXISTS (SELECT 1 FROM job_importers i WHERE i.job_id = j.id AND i.profile_id <> ${profileId})
       AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.profile_id <> ${profileId})
  `);
	return rows.map((r) => Number(r.id));
}

/** The ids of hand-entered jobs nobody holds: no importer and no application. */
export function unheldManualJobsSql(among?: number[]) {
	const scope =
		among === undefined
			? sql``
			: sql`AND j.id IN (${sql.join(
					among.map((id) => sql`${id}`),
					sql`, `
				)})`;
	return sql`
    SELECT j.id FROM jobs j
     WHERE j.created_manually
       ${scope}
       AND NOT EXISTS (SELECT 1 FROM job_importers i WHERE i.job_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id)
     ORDER BY j.id
  `;
}

/**
 * Delete the hand-entered jobs among `ids` that nobody holds any more, and
 * say how many went. Checked again here, after the profile is gone, so a job
 * someone else came to hold in between stays.
 */
export async function deleteUnheldManualJobs(ids: number[]): Promise<number> {
	if (ids.length === 0) return 0;
	const unheld = await queryRawDirect<{ id: number }>(unheldManualJobsSql(ids));
	if (unheld.length === 0) return 0;
	const res = await db.delete(jobs).where(
		inArray(
			jobs.id,
			unheld.map((r) => Number(r.id))
		)
	);
	return res.rowCount ?? unheld.length;
}

/**
 * The match rows hand-entered jobs have for profiles that do not hold them:
 * what the matcher made before it stopped scoring those jobs for everyone.
 */
export function foreignManualJobMatchesSql() {
	return sql`
    SELECT m.id FROM job_matches m
      JOIN jobs j ON j.id = m.job_id
     WHERE j.created_manually
       AND NOT EXISTS (
         SELECT 1 FROM job_importers i WHERE i.job_id = m.job_id AND i.profile_id = m.profile_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM applications a WHERE a.job_id = m.job_id AND a.profile_id = m.profile_id
       )
     ORDER BY m.id
  `;
}
