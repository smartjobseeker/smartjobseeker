/**
 * Hand-entered jobs: deleting the ones nobody holds any more.
 *
 * A job someone typed or pasted in can be a role a recruiter described in
 * confidence, a lead from their own network, or a note to themselves. It is
 * its holders' alone: the profiles with a `job_importers` row for it
 * (entering a job makes one) and the profiles that applied to it. Who may
 * see a job, hand-entered or not, is decided in `job-access.ts`, where that
 * rule grew to cover every job a feed did not bring in.
 *
 * What is left here is the part only hand-entered jobs have. A posting from
 * a job site ages out with the data-retention prune. A hand-entered job was
 * never on a site, so nothing would ever delete it, not even the erasure of
 * the account that wrote it. This module finds the ones only one profile
 * holds and deletes the ones nobody holds.
 */

import { inArray, sql } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect } from '#lib/server/db/index.ts';
import { jobs } from '#lib/server/db/schema.ts';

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
