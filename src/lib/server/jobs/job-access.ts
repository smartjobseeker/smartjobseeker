/**
 * Who may see a job.
 *
 * `jobs` holds one row per posting, however many profiles it reached. That is
 * how postings are stored. It does not decide who sees one. A profile sees a
 * job in two cases:
 *
 * - It **holds** the job: it has a `job_importers` row for it (its own search
 *   read the posting, the nightly pick chose it, or the person typed it in),
 *   or it applied to it.
 * - The posting came from a **career-site feed** (`ats_postings`): the
 *   service fetched it itself, from an endpoint the employer publishes for
 *   that purpose, so nobody's browser and nobody's sign-in is behind it and
 *   it is the same posting for everyone.
 *
 * Every other job is its holders' alone. A posting someone's own browser read
 * on a job site is theirs: another account does not find it in a list, cannot
 * open it by its number and is not scored against it, until its own search
 * reads the same posting. The service passes a person's own finds back to
 * that person, and does not hand them on to the next one.
 *
 * Hand-entered jobs were the first to be kept this way (`manual-jobs.ts`,
 * which still owns their deletion). Browser imports followed on 2026-12-12;
 * before that they were one pool that every account could browse, and be
 * scored against with "community" matching on.
 *
 * "From a feed" is read from the corpus as it stands: a posting row points at
 * the job. When the feed drops the posting and the sweep prunes it, the job
 * goes back to its holders, so a link that is missing hides and never shows.
 * The import side keeps the two kinds apart, so a row a feed points at never
 * carries what a browser read (cloud `scrapers/job-data.ts`).
 *
 * The fragments are for a query whose `jobs` alias is `j`, unless they are
 * handed the job id to test.
 */

import { type SQL, sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';

const J_ID = sql`j.id`;

/**
 * The posting is in the career-site corpus: shared with every profile.
 * `jobId` as in `jobVisibleTo`.
 */
export function fromFeed(jobId: SQL = J_ID) {
	return sql`EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = ${jobId})`;
}

/** The same, for a query whose `jobs` alias is `j`. */
export const FROM_FEED = fromFeed();

/** This profile holds the job: it imported it, or applied to it. */
function heldBy(profileId: number, jobId: SQL) {
	return sql`(
    EXISTS (SELECT 1 FROM job_importers held WHERE held.job_id = ${jobId} AND held.profile_id = ${profileId})
    OR EXISTS (SELECT 1 FROM applications applied WHERE applied.job_id = ${jobId} AND applied.profile_id = ${profileId})
  )`;
}

/**
 * Whether this profile may see a job: it holds it, or a feed brought it in.
 * `jobId` is the column that names the job, for a query that has no `j`: a
 * query over `job_matches` alone passes its `job_id`.
 */
export function jobVisibleTo(profileId: number, jobId: SQL = J_ID) {
	return sql`(${heldBy(profileId, jobId)} OR ${fromFeed(jobId)})`;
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
 * counts that mirror them). Its own imports always. With `includeFeedPool`,
 * which is the profile's "also score career-site jobs found for others"
 * setting, the feed postings other profiles' searches and picks brought in as
 * well. Never another profile's browser import or hand-entered job.
 */
export function matchScope(includeFeedPool: boolean) {
	return includeFeedPool
		? sql`AND (ji.id IS NOT NULL OR ${FROM_FEED})`
		: sql`AND ji.id IS NOT NULL`;
}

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
 * Whether an account may open a job: it came from a feed, or one of the
 * account's profiles imported it or applied to it. Asked of the account, not
 * the selected profile, so switching profiles does not hide a job from the
 * person who found it.
 */
export async function accountMaySeeJob(jobId: number, userId: string): Promise<boolean> {
	const id = sql`${jobId}`;
	const rows = await queryRawDirect<{ may: boolean }>(sql`
    SELECT (${fromFeed(id)} OR ${heldByAccount(userId, id)}) AS may
  `);
	return rows[0]?.may === true;
}

/**
 * The imported posting with this address that the account may see, if there
 * is one. For a caller about to attach something of the account's to a job it
 * names by URL, as a profile import does with an application: an application
 * makes its profile a holder, so taking any row with the URL would let an
 * uploaded file open a job that is someone else's alone. Never a hand-entered
 * job, whoever holds it.
 */
export async function seeableJobByUrl(sourceUrl: string, userId: string): Promise<number | null> {
	const rows = await queryRawDirect<{ id: number }>(sql`
    SELECT j.id FROM jobs j
     WHERE j.source_url = ${sourceUrl}
       AND NOT j.created_manually
       AND (${FROM_FEED} OR ${heldByAccount(userId, J_ID)})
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
 * marks beside them, that a profile has on a job it may no longer see. The
 * job is not from a feed, and the profile neither imported it nor applied.
 * `table` is `job_matches` or `job_statuses`; both key on job and profile.
 */
export function foreignJobRowsSql(table: 'job_matches' | 'job_statuses') {
	return sql`
    SELECT r.id FROM ${sql.identifier(table)} r
      JOIN jobs j ON j.id = r.job_id
     WHERE NOT ${FROM_FEED}
       AND NOT EXISTS (
         SELECT 1 FROM job_importers i WHERE i.job_id = r.job_id AND i.profile_id = r.profile_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM applications a WHERE a.job_id = r.job_id AND a.profile_id = r.profile_id
       )
     ORDER BY r.id
  `;
}
