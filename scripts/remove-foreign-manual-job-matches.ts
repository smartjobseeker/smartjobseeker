/**
 * Clean up after the time when hand-entered jobs were part of the shared pool.
 *
 * A job someone typed in used to be scored for every profile and never
 * deleted (see src/lib/server/jobs/manual-jobs.ts). The code no longer does
 * either. This removes what it left behind:
 *
 * 1. match rows a hand-entered job has for profiles that do not hold it, and
 * 2. hand-entered jobs nobody holds any more: no importer and no application,
 *    which is what the deletion of a profile or an account left of them.
 *
 * Counts by default and changes nothing. Pass --apply to delete.
 *
 *   docker compose exec -T app npx tsx scripts/remove-foreign-manual-job-matches.ts
 *   docker compose exec -T app npx tsx scripts/remove-foreign-manual-job-matches.ts --apply
 *
 * Run once per environment after deploying the release that carries the rule.
 * Safe to run again: the second run finds nothing.
 */

import { inArray } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect } from '#lib/server/db/index.ts';
import { job_matches, jobs } from '#lib/server/db/schema.ts';
import { foreignManualJobMatchesSql, unheldManualJobsSql } from '#lib/server/jobs/manual-jobs.ts';

const apply = process.argv.includes('--apply');
const BATCH = 1000;

async function deleteInBatches(
	table: typeof job_matches | typeof jobs,
	ids: number[]
): Promise<number> {
	let deleted = 0;
	for (let at = 0; at < ids.length; at += BATCH) {
		const batch = ids.slice(at, at + BATCH);
		const res =
			table === job_matches
				? await db.delete(job_matches).where(inArray(job_matches.id, batch))
				: await db.delete(jobs).where(inArray(jobs.id, batch));
		deleted += res.rowCount ?? batch.length;
	}
	return deleted;
}

const matches = (await queryRawDirect<{ id: number }>(foreignManualJobMatchesSql())).map((r) =>
	Number(r.id)
);
const orphans = (await queryRawDirect<{ id: number }>(unheldManualJobsSql())).map((r) =>
	Number(r.id)
);

console.log(`Matches on hand-entered jobs for profiles that do not hold them: ${matches.length}`);
console.log(`Hand-entered jobs nobody holds: ${orphans.length}`);

if (!apply) {
	console.log('Nothing changed. Pass --apply to delete these.');
	process.exit(0);
}

// Matches first: an orphan's own matches go with it by cascade either way.
const matchesDeleted = await deleteInBatches(job_matches, matches);
const jobsDeleted = await deleteInBatches(jobs, orphans);
console.log(`Deleted ${matchesDeleted} match rows and ${jobsDeleted} jobs.`);
process.exit(0);
