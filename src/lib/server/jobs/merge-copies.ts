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
 * applications, marks, resources, match history, run items. It gets the first
 * date the posting was read with, and the URL most of the copies agree on,
 * since a row another company's job was written over still carries that job's.
 *
 * Its text and skills stay its own unless they are no good: none, or far less
 * than a copy has, from a page read before it had loaded. Then the newest full
 * copy's come over and the job is scored again. Status, closing date and pay
 * are the newest that any copy states. For a job applied to, what it says is
 * the record of that, so only its gaps are filled, and its status still moves.
 */
import { sql } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import {
	isSamePosting,
	isStub,
	muchShorter,
	namesAnotherPlace,
	postingAddress,
	postingId,
	postingKey,
	postingKeys,
	sharesId,
	type PostingIdentity
} from '#lib/server/jobs/same-posting.ts';

export interface StoredCopy extends PostingIdentity {
	id: number;
	job_platform_id: number | null;
	platform: string | null;
	date_posted: string | null;
	/** Ids of the profiles that imported or applied to it, sorted and joined. */
	holders: string;
	applied: boolean;
	marked: boolean;
	status: string;
	/** When it was last read, in a form that sorts. */
	last_scraped: string | null;
	has_skills: boolean;
	states: Record<Fact, boolean>;
}

/** What a posting may state, and the columns that say it. Each moves as one. */
const FACTS = {
	closing: ['closes_on'],
	pay: ['salary_min', 'salary_max', 'salary_currency', 'salary_period', 'salary_duration_weeks'],
	place: ['office_location', 'region'],
	arrangement: ['work_location'],
	types: ['job_types'],
	levels: ['experience_levels']
} as const;
export type Fact = keyof typeof FACTS;
/** The facts that change while a posting is up, so that the newest one counts. */
const MOVES: Fact[] = ['closing', 'pay'];

const TEXT = [
	'job_description',
	'company_description',
	'source_html_stripped',
	'ai_chat_extraction'
];
const SKILLS = ['skills_required', 'skills_preferred', 'responsibilities', 'soft_skills'];

export interface CopyGroup {
	keep: StoredCopy;
	/** The others, oldest first. */
	drop: StoredCopy[];
	date_posted: string | null;
	source_url: string | null;
	/** What the site knew the copies by, besides that address. */
	other_posting_keys: string[];
	status: string;
	/** The copy whose text the job takes over, if its own is no good. */
	text_from: StoredCopy | null;
	/** The copy whose skills it takes over: that one, or any if it has none itself. */
	skills_from: StoredCopy | null;
	/** The copy each of these comes from, where that is not the job itself. */
	facts_from: Partial<Record<Fact, StoredCopy>>;
}

/** The copies to take text and skills from, or null where the job's own will do. */
function betterReading(
	keep: StoredCopy,
	newestFirst: StoredCopy[]
): Pick<CopyGroup, 'text_from' | 'skills_from'> {
	const longest = newestFirst.reduce((a, b) =>
		(b.job_description?.length ?? 0) > (a.job_description?.length ?? 0) ? b : a
	).job_description;
	const isFull = (c: StoredCopy) =>
		!isStub(c.job_description) && !muchShorter(c.job_description, longest);

	let text_from: StoredCopy | null = null;
	if (keep.applied ? isStub(keep.job_description) : !isFull(keep)) {
		const full = newestFirst.filter((c) => c !== keep && isFull(c));
		text_from = full.find((c) => c.has_skills) ?? full[0] ?? null;
	}
	if (text_from?.has_skills) return { text_from, skills_from: text_from };
	const skills_from = keep.has_skills ? null : (newestFirst.find((c) => c.has_skills) ?? null);
	return { text_from, skills_from };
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

	const newestFirst = [...copies].sort(
		(a, b) => (b.last_scraped ?? '').localeCompare(a.last_scraped ?? '') || b.id - a.id
	);
	const facts_from: CopyGroup['facts_from'] = {};
	for (const fact of Object.keys(FACTS) as Fact[]) {
		if (keep.states[fact] && (keep.applied || !MOVES.includes(fact))) continue;
		const source = newestFirst.find((c) => c.states[fact]);
		if (source && source !== keep) facts_from[fact] = source;
	}

	return {
		keep,
		drop: byAge.filter((c) => c !== keep),
		date_posted: byAge.find((c) => c.date_posted)?.date_posted ?? null,
		source_url: url,
		other_posting_keys: [...new Set(byAge.flatMap(postingKeys))].filter(
			(key) => key !== postingKey(url)
		),
		status: newestFirst[0].status,
		...betterReading(keep, newestFirst),
		facts_from
	};
}

/** The groups of two or more among these jobs. Pure, so the rule is testable. */
export function groupCopies(jobs: StoredCopy[]): CopyGroup[] {
	const groupOfJob = new Map(jobs.map((job) => [job.id, [job]]));

	// Only jobs off one board that share an id or a title can be copies.
	const sharingId = new Map<string, StoredCopy[]>();
	const sharingTitle = new Map<string, StoredCopy[]>();
	const put = (buckets: Map<string, StoredCopy[]>, key: string, job: StoredCopy) => {
		const bucket = buckets.get(key);
		if (bucket) bucket.push(job);
		else buckets.set(key, [job]);
	};
	for (const job of jobs) {
		const from = `${job.holders} ${job.job_platform_id}`;
		const id = postingId(job.source_url) ?? postingAddress(job.source_url);
		if (id) put(sharingId, `${from} ${id}`, job);
		put(sharingTitle, `${from} ${job.title?.toLowerCase()}`, job);
	}

	// "The same posting" does not carry over from pair to pair: a copy that
	// names no place matches the opening in one city and the one in another.
	// So two groups join only if nobody in one names another place than somebody
	// in the other. Under one id the place is only read differently.
	const cityApart = (a: StoredCopy, b: StoredCopy) => namesAnotherPlace(a, b) && !sharesId(a, b);
	// By id first, so that each posting is whole before reposts are looked at.
	for (const bucket of [...sharingId.values(), ...sharingTitle.values()]) {
		for (let i = 0; i < bucket.length; i++) {
			for (let j = i + 1; j < bucket.length; j++) {
				const [a, b] = [groupOfJob.get(bucket[i].id)!, groupOfJob.get(bucket[j].id)!];
				if (a === b || !isSamePosting(bucket[i], bucket[j])) continue;
				if (a.some((x) => b.some((y) => cityApart(x, y)))) continue;
				a.push(...b);
				for (const job of b) groupOfJob.set(job.id, a);
			}
		}
	}

	return [...new Set(groupOfJob.values())].filter((g) => g.length > 1).map(groupOf);
}

/** Whether a json column holds a list with something in it. */
const filled = (column: string) =>
	sql.raw(
		`(CASE WHEN json_typeof(${column}) = 'array' THEN json_array_length(${column}) > 0 ELSE false END)`
	);

/** Every group of copies stored now. */
export async function findCopies(): Promise<CopyGroup[]> {
	const rows = await queryRawDirect<StoredCopy>(sql`
    SELECT j.id, j.title, j.company, j.office_location, j.job_description, j.source_url,
      j.other_posting_keys,
      -- Only where there is another to compare it with: a page is 40 KB.
      CASE WHEN count(*) OVER (PARTITION BY j.job_platform_id, lower(j.title), lower(j.company)) > 1
        THEN j.source_html_stripped END AS source_html_stripped,
      j.job_platform_id, p.name AS platform, j.date_posted::text AS date_posted,
      coalesce((
        SELECT string_agg(h.profile_id::text, ',' ORDER BY h.profile_id) FROM (
          SELECT profile_id FROM job_importers WHERE job_id = j.id
          UNION SELECT profile_id FROM applications WHERE job_id = j.id
        ) h
      ), '') AS holders,
      EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id) AS applied,
      EXISTS (SELECT 1 FROM job_statuses s WHERE s.job_id = j.id) AS marked,
      j.status, to_char(j.last_scraped AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS last_scraped,
      ${filled('j.skills_required')} OR ${filled('j.skills_preferred')} AS has_skills,
      json_build_object(
        'closing', j.closes_on IS NOT NULL,
        'pay', j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL,
        'place', j.office_location IS NOT NULL,
        'arrangement', ${filled('j.work_location')},
        'types', ${filled('j.job_types')},
        'levels', ${filled('j.experience_levels')}
      ) AS states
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
        other_posting_keys = ${sql.param(group.other_posting_keys)}::text[],
        status = ${group.status},
        scrape_count = totals.reads,
        last_scraped = totals.last_read
      FROM (
        SELECT sum(coalesce(scrape_count, 0))::int AS reads, max(last_scraped) AS last_read
        FROM jobs WHERE id IN (${all})
      ) totals
      WHERE jobs.id = ${keep}`);

		const take = (columns: readonly string[], from: StoredCopy) =>
			tx.execute(sql`
        UPDATE jobs SET ${sql.raw(columns.map((c) => `${c} = copy.${c}`).join(', '))}
        FROM jobs copy WHERE jobs.id = ${keep} AND copy.id = ${from.id}`);
		if (group.text_from) await take(TEXT, group.text_from);
		if (group.skills_from) await take(SKILLS, group.skills_from);
		for (const [fact, from] of Object.entries(group.facts_from)) {
			await take(FACTS[fact as Fact], from);
		}
		// As the import does when it finds a job changed: the score is of a text
		// or a status it no longer has.
		const closed = group.status === 'closed' && group.keep.status !== 'closed';
		if (group.text_from || group.skills_from || closed) {
			await tx.execute(
				sql`UPDATE job_matches SET rescore_requested_at = now() WHERE job_id = ${keep}`
			);
		}

		// Takes their remaining marks, matches and importer rows along.
		await tx.execute(sql`DELETE FROM jobs WHERE id IN (${dropped})`);
	});
}
