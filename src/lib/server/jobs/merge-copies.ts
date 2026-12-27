/**
 * Fold the copies of one posting into one job.
 *
 * Until 2026-12-27 an import did not know its own job again when the board
 * showed no date or a vague one, and stored another copy on every run
 * (`same-posting.ts` has the story, and the rule both use). This finds the
 * copies already stored. `scripts/merge-job-copies.ts` runs it.
 *
 * Only jobs a browser import brought in: never one entered by hand, nor one a
 * career-site feed points at. And only copies held by the same profiles, so
 * folding them shows nobody a job they did not have.
 *
 * The job that stays is the one applied to, else one with a mark on it (saved,
 * not interested), else the oldest. It takes over what hangs off the others:
 * applications, marks, resources, match history, run items. It keeps its own
 * text and score, gets the first date the posting was read with, and the URL
 * most of the copies agree on, since a row another company's job was written
 * over still carries that job's.
 */
import { sql } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import { isSamePosting, postingId, type PostingIdentity } from '#lib/server/jobs/same-posting.ts';

export interface StoredCopy extends PostingIdentity {
	id: number;
	job_platform_id: number | null;
	platform: string | null;
	date_posted: string | null;
	/** Ids of the profiles that imported or applied to it, sorted and joined. */
	holders: string;
	applied: boolean;
	marked: boolean;
}

export interface CopyGroup {
	keep: StoredCopy;
	/** The others, oldest first. */
	drop: StoredCopy[];
	date_posted: string | null;
	source_url: string | null;
}

/** Which job stays, and what it gets from the others. `copies` is never empty. */
function groupOf(copies: StoredCopy[]): CopyGroup {
	const byAge = [...copies].sort((a, b) => a.id - b.id);
	const keep = byAge.find((c) => c.applied) ?? byAge.find((c) => c.marked) ?? byAge[0];

	const votes = new Map<string, number>();
	for (const c of byAge) {
		const id = postingId(c.source_url);
		if (id) votes.set(id, (votes.get(id) ?? 0) + 1);
	}
	const own = postingId(keep.source_url);
	const most = Math.max(0, ...votes.values());
	// Its own id when that ties, else the most common one, off its newest copy.
	const id =
		own && votes.get(own) === most ? own : [...votes].find(([, count]) => count === most)?.[0];
	const url =
		!id || id === own
			? keep.source_url
			: byAge.findLast((c) => postingId(c.source_url) === id)!.source_url;

	return {
		keep,
		drop: byAge.filter((c) => c !== keep),
		date_posted: byAge.find((c) => c.date_posted)?.date_posted ?? null,
		source_url: url
	};
}

/** The groups of two or more among these jobs. Pure, so the rule is testable. */
export function groupCopies(jobs: StoredCopy[]): CopyGroup[] {
	const parent = new Map(jobs.map((j) => [j.id, j.id]));
	const root = (id: number): number => {
		let at = id;
		while (parent.get(at) !== at) at = parent.get(at)!;
		return at;
	};

	// Only jobs that share an id, or a title on one board, can be copies.
	const buckets = new Map<string, StoredCopy[]>();
	const put = (key: string, job: StoredCopy) => {
		const bucket = buckets.get(key);
		if (bucket) bucket.push(job);
		else buckets.set(key, [job]);
	};
	for (const job of jobs) {
		const id = postingId(job.source_url);
		if (id) put(`${job.holders} ${id}`, job);
		put(`${job.holders} ${job.job_platform_id} ${job.title?.toLowerCase()}`, job);
	}
	for (const bucket of buckets.values()) {
		for (let i = 0; i < bucket.length; i++) {
			for (let j = i + 1; j < bucket.length; j++) {
				const [a, b] = [root(bucket[i].id), root(bucket[j].id)];
				if (a !== b && isSamePosting(bucket[i], bucket[j])) parent.set(b, a);
			}
		}
	}

	const groups = new Map<number, StoredCopy[]>();
	for (const job of jobs) {
		const at = root(job.id);
		groups.set(at, [...(groups.get(at) ?? []), job]);
	}
	return [...groups.values()].filter((g) => g.length > 1).map(groupOf);
}

/** Every group of copies stored now. */
export async function findCopies(): Promise<CopyGroup[]> {
	const rows = await queryRawDirect<StoredCopy>(sql`
    SELECT j.id, j.title, j.company, j.office_location, j.job_description, j.source_url,
      j.job_platform_id, p.name AS platform, j.date_posted::text AS date_posted,
      coalesce((
        SELECT string_agg(h.profile_id::text, ',' ORDER BY h.profile_id) FROM (
          SELECT profile_id FROM job_importers WHERE job_id = j.id
          UNION SELECT profile_id FROM applications WHERE job_id = j.id
        ) h
      ), '') AS holders,
      EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id) AS applied,
      EXISTS (SELECT 1 FROM job_statuses s WHERE s.job_id = j.id) AS marked
    FROM jobs j
    JOIN job_platforms p ON p.id = j.job_platform_id AND p.fetch_mode = 'browser'
    WHERE NOT j.created_manually
      AND NOT EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = j.id)
    ORDER BY j.id
  `);
	return groupCopies(rows.map((r) => ({ ...r, id: Number(r.id) })));
}

/**
 * Fold one group. In one transaction: either the copies are gone and all they
 * carried is on the job that stays, or nothing changed.
 */
export async function mergeCopies(group: CopyGroup): Promise<void> {
	const keep = group.keep.id;
	const dropped = sqlJoin(group.drop.map((c) => c.id));
	const all = sqlJoin([keep, ...group.drop.map((c) => c.id)]);

	await db.transaction(async (tx) => {
		// Tables that take any number of rows per job.
		await tx.execute(sql`UPDATE applications SET job_id = ${keep} WHERE job_id IN (${dropped})`);
		await tx.execute(sql`UPDATE job_resources SET job_id = ${keep} WHERE job_id IN (${dropped})`);
		await tx.execute(
			sql`UPDATE job_match_history SET job_id = ${keep} WHERE job_id IN (${dropped})`
		);
		await tx.execute(
			sql`UPDATE search_task_run_items SET job_id = ${keep} WHERE job_id IN (${dropped})`
		);

		// Tables with one row per profile and job: what the job that stays
		// already has is kept, and a profile it has nothing for gets the newest.
		await tx.execute(sql`
      UPDATE job_statuses SET job_id = ${keep} WHERE id IN (
        SELECT DISTINCT ON (profile_id) id FROM job_statuses s
        WHERE job_id IN (${dropped})
          AND NOT EXISTS (SELECT 1 FROM job_statuses k WHERE k.job_id = ${keep} AND k.profile_id = s.profile_id)
        ORDER BY profile_id, coalesce(date_updated, date_created) DESC NULLS LAST, id DESC
      )`);
		await tx.execute(sql`
      UPDATE job_matches SET job_id = ${keep} WHERE id IN (
        SELECT DISTINCT ON (profile_id) id FROM job_matches m
        WHERE job_id IN (${dropped})
          AND NOT EXISTS (SELECT 1 FROM job_matches k WHERE k.job_id = ${keep} AND k.profile_id = m.profile_id)
        ORDER BY profile_id, date_created DESC NULLS LAST, id DESC
      )`);
		await tx.execute(sql`
      UPDATE job_importers SET job_id = ${keep} WHERE id IN (
        SELECT DISTINCT ON (profile_id) id FROM job_importers i
        WHERE job_id IN (${dropped})
          AND NOT EXISTS (SELECT 1 FROM job_importers k WHERE k.job_id = ${keep} AND k.profile_id = i.profile_id)
        ORDER BY profile_id, date_created, id
      )`);
		// First found, and first seen.
		await tx.execute(sql`
      UPDATE job_importers k SET date_created = first.found, shown_at = first.shown
      FROM (
        SELECT profile_id, min(date_created) AS found, min(shown_at) AS shown
        FROM job_importers WHERE job_id IN (${all}) GROUP BY profile_id
      ) first
      WHERE k.job_id = ${keep} AND k.profile_id = first.profile_id`);

		await tx.execute(sql`
      UPDATE jobs SET
        date_posted = ${group.date_posted},
        source_url = ${group.source_url},
        scrape_count = totals.reads,
        last_scraped = totals.last_read
      FROM (
        SELECT sum(coalesce(scrape_count, 0))::int AS reads, max(last_scraped) AS last_read
        FROM jobs WHERE id IN (${all})
      ) totals
      WHERE jobs.id = ${keep}`);

		// Takes their remaining marks, matches and importer rows along.
		await tx.execute(sql`DELETE FROM jobs WHERE id IN (${dropped})`);
	});
}
