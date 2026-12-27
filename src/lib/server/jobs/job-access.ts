/**
 * Who may see a job.
 *
 * `jobs` holds one row per feed posting, however many profiles it reached, and
 * for a posting a browser read one row per profile that read it (since
 * 2026-12-27, `upsert-job.ts`; before that, two profiles could share one).
 * That is how postings are stored. It does not decide who sees one. A profile sees a
 * job when it **holds** it: it has a `job_importers` row for it (its own
 * search read the posting, its feed task or the nightly pick brought it in,
 * or the person typed it in), or it applied to it.
 *
 * Every job is its holders' alone. Another account does not find it in a
 * list, cannot open it by its number and is not scored against it, until an
 * import of its own brings in the same posting. The service passes a person's
 * own finds back to that person, and does not hand them on to the next one.
 *
 * Hand-entered jobs were the first to be kept this way (`manual-jobs.ts`,
 * which still owns their deletion). Browser imports followed on 2026-12-12;
 * before that they were one pool that every account could browse, and be
 * scored against with "community" matching on, a setting that went with it.
 * Postings from a career-site feed (`ats_postings`) were the last exception:
 * the service fetches those itself, so one that any profile's import had
 * brought into `jobs` stayed open to every account. That went the same day.
 * A feed's posting reaches a profile as an import like any other, so the
 * rule has no second case, and it no longer depends on the corpus row still
 * being there.
 *
 * `fromFeed` stays for the one caller that asks where a posting came from
 * and not who may see it: a demo copy takes over the feed postings its
 * source holds, and never one a browser read (`demo/provision.ts`). The
 * import side keeps the two kinds apart, so a row a feed points at never
 * carries what a browser read (`jobs/upsert-job.ts`).
 *
 * The fragments are for a query whose `jobs` alias is `j`, unless they are
 * handed the job id to test.
 */

import { type SQL, sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';

const J_ID = sql`j.id`;

/**
 * The posting is in the career-site corpus: the service fetched it itself.
 * Where a posting came from, not who may see it. `jobId` as in
 * `jobVisibleTo`. Read from the corpus as it stands, so it is false again
 * once the feed drops the posting and the sweep prunes its row.
 */
export function fromFeed(jobId: SQL = J_ID) {
	return sql`EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = ${jobId})`;
}

/** This profile holds the job: it imported it, or applied to it. */
function heldBy(profileId: number, jobId: SQL) {
	return sql`(
    EXISTS (SELECT 1 FROM job_importers held WHERE held.job_id = ${jobId} AND held.profile_id = ${profileId})
    OR EXISTS (SELECT 1 FROM applications applied WHERE applied.job_id = ${jobId} AND applied.profile_id = ${profileId})
  )`;
}

/**
 * Whether this profile may see a job: it holds it. `jobId` is the column
 * that names the job, for a query that has no `j`: a query over
 * `job_matches` alone passes its `job_id`.
 */
export function jobVisibleTo(profileId: number, jobId: SQL = J_ID) {
	return heldBy(profileId, jobId);
}

/**
 * The condition every list of jobs carries: only what this profile may see.
 * A list of a profile's matches carries it too. A match row is not a pass:
 * rows exist that the old pool wrote, that a demo copied from its template,
 * and that staff made by scoring a job for themselves.
 */
export function visibleJobsOnly(profileId: number) {
	return sql`AND ${jobVisibleTo(profileId)}`;
}

/**
 * Which jobs a profile is scored against, for a query that already left-joins
 * `job_importers ji` on that profile (the matcher's candidate queries and the
 * counts that mirror them): the ones it imported. Narrower than what it may
 * see by the jobs it applied to and did not import. Until 2026-12-12 a profile
 * could ask to be scored against everything other profiles had imported as
 * well ("community" matching); that setting is gone.
 */
export const OWN_IMPORTS_ONLY = sql`AND ji.id IS NOT NULL`;

/** One of the account's profiles holds the job. */
function heldByAccount(userId: string, jobId: SQL) {
	return sql`(
    EXISTS (
      SELECT 1 FROM job_importers i
        JOIN profiles p ON p.id = i.profile_id
       WHERE i.job_id = ${jobId} AND p.user_id = ${userId}
    ) OR EXISTS (
      SELECT 1 FROM applications a
        JOIN profiles p ON p.id = a.profile_id
       WHERE a.job_id = ${jobId} AND p.user_id = ${userId}
    )
  )`;
}

/**
 * Whether an account may open a job: one of its profiles imported it or
 * applied to it. Asked of the account, not the selected profile, so
 * switching profiles does not hide a job from the person who found it.
 */
export async function accountMaySeeJob(jobId: number, userId: string): Promise<boolean> {
	const id = sql`${jobId}`;
	const rows = await queryRawDirect<{ may: boolean }>(sql`
    SELECT ${heldByAccount(userId, id)} AS may
  `);
	return rows[0]?.may === true;
}

/**
 * The imported posting with this address that the account may see, if there
 * is one. For a caller about to attach something of the account's to a job it
 * names by URL, as a profile import does with an application: an application
 * makes its profile a holder, so taking any row with the URL would let an
 * uploaded file open a job that is someone else's alone. That holds for a
 * posting from a feed too. Never a hand-entered job, whoever holds it.
 */
export async function seeableJobByUrl(sourceUrl: string, userId: string): Promise<number | null> {
	const rows = await queryRawDirect<{ id: number }>(sql`
    SELECT j.id FROM jobs j
     WHERE j.source_url = ${sourceUrl}
       AND NOT j.created_manually
       AND ${heldByAccount(userId, J_ID)}
     ORDER BY j.id
     LIMIT 1
  `);
	return rows[0] ? Number(rows[0].id) : null;
}

/**
 * The job with this address that was made for this profile alone, if there is
 * one: entered by hand, or made by an import (`created_manually` either way).
 * `seeableJobByUrl` never returns such a job, because one is edited by the
 * profile that holds it and another profile's text must not change under it.
 * The profile's own is the exception: an import that runs again over the
 * same profile finds the job its last run made, instead of making it twice.
 */
export async function ownManualJobByUrl(
	sourceUrl: string,
	profileId: number
): Promise<number | null> {
	const rows = await queryRawDirect<{ id: number }>(sql`
    SELECT j.id FROM jobs j
      JOIN job_importers ji ON ji.job_id = j.id
     WHERE j.source_url = ${sourceUrl}
       AND j.created_manually
       AND ji.profile_id = ${profileId}
     ORDER BY j.id
     LIMIT 1
  `);
	return rows[0] ? Number(rows[0].id) : null;
}

/**
 * The same question for one profile, where the caller acts for a profile and
 * not for an account (an API key, the assistant, a background job).
 */
export async function profileMaySeeJob(jobId: number, profileId: number): Promise<boolean> {
	const rows = await queryRawDirect<{ may: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM jobs j WHERE j.id = ${jobId} ${visibleJobsOnly(profileId)}
    ) AS may
  `);
	return rows[0]?.may === true;
}

/**
 * Which of these jobs the profile may see, for a caller that already has the
 * ids from somewhere that is not a list of jobs: a run's items, a stored
 * reference. One query for the lot.
 */
export async function visibleJobIds(profileId: number, jobIds: number[]): Promise<Set<number>> {
	if (jobIds.length === 0) return new Set();
	const rows = await queryRawDirect<{ id: number }>(sql`
    SELECT j.id FROM jobs j
     WHERE j.id IN (${sql.join(
				jobIds.map((id) => sql`${id}`),
				sql`, `
			)})
       ${visibleJobsOnly(profileId)}
  `);
	return new Set(rows.map((r) => Number(r.id)));
}

/**
 * What the shared pool left behind: match rows, and the saved or dismissed
 * marks beside them, that a profile has on a job it may no longer see,
 * because it neither imported it nor applied. A posting from a feed counts
 * like any other. `table` is `job_matches` or `job_statuses`; both key on
 * job and profile.
 */
export function foreignJobRowsSql(table: 'job_matches' | 'job_statuses') {
	return sql`
    SELECT r.id FROM ${sql.identifier(table)} r
     WHERE NOT EXISTS (
         SELECT 1 FROM job_importers i WHERE i.job_id = r.job_id AND i.profile_id = r.profile_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM applications a WHERE a.job_id = r.job_id AND a.profile_id = r.profile_id
       )
     ORDER BY r.id
  `;
}
