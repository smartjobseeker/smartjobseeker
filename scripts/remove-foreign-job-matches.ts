/**
 * Clean up after the time when imported jobs were one pool for every account.
 *
 * A job is now seen by the profiles that hold it (they imported it or applied
 * to it) and by nobody else (src/lib/server/jobs/job-access.ts). Before
 * that, any account could browse every imported posting, and a profile with
 * "community" matching on was scored against postings other people's
 * browsers had read. A posting from a career-site feed stayed open to every
 * account a little longer and is counted here like any other. The code no
 * longer does any of it, and the lists already leave those rows out. This
 * removes what the old behaviour left behind:
 *
 * 1. match rows a profile has on a job it may no longer see,
 * 2. the saved and dismissed marks it put on such jobs, and
 * 3. hand-entered jobs nobody holds any more: no importer and no application,
 *    which is what the deletion of a profile or an account left of them.
 *
 * A job the profile applied to is held, so its match and its mark stay. A job
 * it saved and never imported goes: say so to anyone who may miss one, since
 * their own search brings it back if the posting is still up.
 *
 * Counts by default and changes nothing. Pass --apply to delete.
 *
 *   docker compose exec -T app npx tsx scripts/remove-foreign-job-matches.ts
 *   docker compose exec -T app npx tsx scripts/remove-foreign-job-matches.ts --apply
 *
 * Run once per environment after deploying the release that carries the rule.
 * Safe to run again: the second run finds nothing. It replaces
 * remove-foreign-manual-job-matches.ts, which did the same for hand-entered
 * jobs alone and ran on dev and preview on 2026-12-05.
 */

import { inArray, sql } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect } from '#lib/server/db/index.ts';
import { job_matches, job_statuses, jobs } from '#lib/server/db/schema.ts';
import { foreignJobRowsSql } from '#lib/server/jobs/job-access.ts';
import { unheldManualJobsSql } from '#lib/server/jobs/manual-jobs.ts';

const apply = process.argv.includes('--apply');
const BATCH = 1000;

type Table = typeof job_matches | typeof job_statuses | typeof jobs;

async function deleteInBatches(table: Table, ids: number[]): Promise<number> {
	let deleted = 0;
	for (let at = 0; at < ids.length; at += BATCH) {
		const batch = ids.slice(at, at + BATCH);
		const res = await db.delete(table).where(inArray(table.id, batch));
		deleted += res.rowCount ?? batch.length;
	}
	return deleted;
}

const ids = async (query: ReturnType<typeof foreignJobRowsSql>) =>
	(await queryRawDirect<{ id: number }>(query)).map((r) => Number(r.id));

const matches = await ids(foreignJobRowsSql('job_matches'));
const marks = await ids(foreignJobRowsSql('job_statuses'));
const orphans = await ids(unheldManualJobsSql());

const [split] = await queryRawDirect<{ profiles: number; scored: number; saved: number }>(sql`
  SELECT
    (SELECT COUNT(DISTINCT m.profile_id) FROM job_matches m
      WHERE m.id IN (${foreignJobRowsSql('job_matches')}))::int AS profiles,
    (SELECT COUNT(*) FROM job_matches m
      WHERE m.score > 0 AND m.id IN (${foreignJobRowsSql('job_matches')}))::int AS scored,
    (SELECT COUNT(*) FROM job_statuses s
      WHERE s.status = 'saved' AND s.id IN (${foreignJobRowsSql('job_statuses')}))::int AS saved
`);

console.log(
	`Matches on jobs the profile may no longer see: ${matches.length} ` +
		`(${split?.scored ?? 0} with a score above 0, across ${split?.profiles ?? 0} profiles)`
);
console.log(
	`Saved and dismissed marks on such jobs: ${marks.length} (${split?.saved ?? 0} of them saved)`
);
console.log(`Hand-entered jobs nobody holds: ${orphans.length}`);

if (!apply) {
	console.log('Nothing changed. Pass --apply to delete these.');
	process.exit(0);
}

// Matches and marks first: an orphan's own rows go with it by cascade either way.
const matchesDeleted = await deleteInBatches(job_matches, matches);
const marksDeleted = await deleteInBatches(job_statuses, marks);
const jobsDeleted = await deleteInBatches(jobs, orphans);
console.log(`Deleted ${matchesDeleted} match rows, ${marksDeleted} marks and ${jobsDeleted} jobs.`);
process.exit(0);
