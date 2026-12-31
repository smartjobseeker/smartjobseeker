/**
 * Sweeping one ATS board: fetch it, upsert its postings into `ats_postings`,
 * close the postings a complete fetch no longer lists, and record the board's
 * health on its `ats_boards` row. Shared by the nightly worker job
 * (`sweep-job.ts`, the `ats-board` queue) and the hand-run script
 * (`scripts/ats-sweep.ts`), so the two cannot drift apart. The rules are
 * planning/ATS-FEEDS.md's:
 *
 * - 404 marks the board `gone`.
 * - 429 marks it `throttled`; a 429 that arrives in under 200 ms on three
 *   consecutive sweeps marks it `closed` (an instant, permanent 429 is a
 *   closed feed, not throttling: the spike's Personio finding).
 * - Only a complete fetch closes postings. An error closes nothing.
 * - A closed posting that was promoted closes its job and asks for a rescore,
 *   the way `upsertJob` does when a rescrape finds a job closed. A job is
 *   never deleted here: `closed` is the flag, and a posting the board lists
 *   again takes it off.
 * - A board that shows only its newest postings (a window) cannot say what
 *   closed before the window. A promoted posting that dropped out of it is
 *   marked `stale` once it is as old as an import would call stale.
 * - Where the site can be asked about a posting (`checkPostings`), the ones the
 *   fetch did not list are asked about, and one past its own expiry date is
 *   closed. Himalayas and Jobicy list only what is new.
 * - Copies of one opening per office are merged into one row (merge.ts).
 * - Each location gets the position of its city where the gazetteer knows
 *   it (coords.ts), for stage 2's radius.
 * - Before a sweep: postings closed over 7 days ago and postings published
 *   over 120 days ago that no job references are deleted, and the sweep
 *   refuses to start under 10 GB free. The first sweep filled the dev disk.
 */
import { statfsSync } from 'node:fs';
import { notExists, type SQL } from 'drizzle-orm';
import {
	and,
	asc,
	dbDirect as db,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	ne,
	sql
} from '#lib/server/db/index.ts';
import { ats_boards, ats_postings, job_matches, jobs } from '#lib/server/db/schema.ts';
import { redactJson, type Remover } from '#lib/server/jobs/person-removal.ts';
import { currentRemover } from '#lib/server/jobs/posting-removals.ts';
import { dropAgedOut } from './aged-out.js';
import { cityIndex, locate, type CityIndex } from './coords.js';
import { postingRegions } from './geo.js';
import { fetcherFor } from './index.js';
import { mergeOfficeCopies, type KnownRows } from './merge.js';
import { AtsHttpError, type AtsFetcher, type AtsPosting, type AtsProvider } from './types.js';

export const INSTANT_429_MS = 200;
export const CLOSED_AFTER_INSTANT_429S = 3;
const UPSERT_CHUNK = 200;
export const PRUNE_CLOSED_AFTER_DAYS = 7;
export const PRUNE_PUBLISHED_AFTER_DAYS = 120;
/** The free disk a sweep wants before it starts; the corpus is 3.7 GB and a sweep rewrites it. */
export const MIN_FREE_GB = 10;
/** Board statuses a sweep fetches: `gone` and `closed` boards are left alone. */
export const SWEEPABLE_STATUSES = ['live', 'throttled'] as const;

export type BoardRow = {
	id: number;
	provider: string;
	slug: string;
	consecutive_failures: number;
};

/** What one board's sweep came to; the board row has been updated accordingly. */
export type BoardOutcome =
	| { kind: 'ok'; upserted: number; closed: number }
	| { kind: 'gone' }
	| { kind: 'throttled'; retryAfterMs: number | null }
	| { kind: 'closed' }
	| { kind: 'error'; message: string };

/** As much as a posting can hold and still be searched: Postgres refuses a `tsvector` over 1 MB. */
const CONTENT_MAX = 200_000;
const INT_MAX = 2_147_483_647;

/** An amount the column can hold. One posting it can't would fail the whole board's insert. */
const amount = (n: number | null) => (n !== null && Math.abs(n) <= INT_MAX ? n : null);

function postingRow(boardId: number, p: AtsPosting, cities: CityIndex, remover: Remover) {
	// A sweep writes a posting again every night, so a person who asked to be
	// taken out of postings is taken out here, each time, or they would be
	// back by morning (oss jobs/person-removal.ts): out of every text of the
	// posting that is stored, and out of the board's own record of it.
	const clean = <T extends string | null>(text: T): T =>
		text ? (remover.redact(text).text as T) : text;
	return {
		board_id: boardId,
		external_id: p.externalId.slice(0, 255),
		title: clean(p.title).slice(0, 512),
		company_name: clean(p.companyName)?.slice(0, 255) ?? null,
		location_text: clean(p.locationText),
		city: p.city,
		country_code: p.countryCode,
		country_codes: p.countryCodes,
		region_countries: postingRegions(p.countryCode, [
			p.locationText,
			...p.locations.map((l) => l.text)
		]),
		// A position where the gazetteer knows the city, for stage 2's radius (coords.ts).
		locations: p.locations.map((l) => ({
			text: clean(l.text),
			city: l.city,
			country_code: l.countryCode,
			...locate(l, cities)
		})),
		work_location: p.workLocation,
		employment_type: p.employmentType,
		hours_commitment: p.hoursCommitment,
		experience_level: p.experienceLevel,
		hours_min: p.hoursMin,
		hours_max: p.hoursMax,
		salary_min: amount(p.salaryMin),
		salary_max: amount(p.salaryMax),
		salary_currency: p.salaryCurrency?.slice(0, 8) ?? null,
		salary_period: p.salaryPeriod,
		department: clean(p.department),
		content_text: clean(p.contentText).slice(0, CONTENT_MAX),
		apply_url: p.applyUrl?.slice(0, 2048) ?? null,
		source_url: p.sourceUrl.slice(0, 2048),
		published_at: p.publishedAt,
		provider_updated_at: p.providerUpdatedAt,
		raw: redactJson(p.raw ?? {}, remover).value
	};
}

/**
 * A posting that was promoted into `jobs` and has now disappeared from its
 * board closes the job. Flag its matches for a rescore rather than deleting
 * them, exactly as `upsertJob` does on a rescrape that finds a job closed: the
 * row stays so the previous score is still shown, and the matcher clears the
 * flag once it has re-scored.
 *
 * Not while another posting of the job is open: several sites can list one job,
 * and on some of them anyone can place a posting and take it down.
 */
async function closePromotedJobs(jobIds: number[]) {
	if (!jobIds.length) return;
	const closed = await db
		.update(jobs)
		.set({ status: 'closed', date_updated: new Date() })
		.where(
			and(
				inArray(jobs.id, jobIds),
				ne(jobs.status, 'closed'),
				notExists(
					db
						.select({ id: ats_postings.id })
						.from(ats_postings)
						.where(and(eq(ats_postings.job_id, jobs.id), isNull(ats_postings.closed_at)))
				)
			)
		)
		.returning({ id: jobs.id });
	if (!closed.length) return;
	await db
		.update(job_matches)
		.set({ rescore_requested_at: new Date() })
		.where(
			inArray(
				job_matches.job_id,
				closed.map((j) => j.id)
			)
		);
}

/**
 * The board's promoted postings that are closed now. Read before a fetch is
 * written, so the ones it lists again can be told from the ones still closed.
 */
async function closedPromotedRows(boardId: number): Promise<{ id: number; job_id: number }[]> {
	const rows = await db
		.select({ id: ats_postings.id, job_id: ats_postings.job_id })
		.from(ats_postings)
		.where(
			and(
				eq(ats_postings.board_id, boardId),
				sql`${ats_postings.closed_at} IS NOT NULL`,
				sql`${ats_postings.job_id} IS NOT NULL`
			)
		);
	return rows.filter((r): r is { id: number; job_id: number } => r.job_id != null);
}

/**
 * A board lists a promoted posting again after a fetch that did not: the row
 * is reopened by the upsert, and this takes the `closed` flag off its job.
 * Without it the job said "Closed" for good while its board showed it (13 jobs
 * on dev, 2026-12-06). Only `closed` is undone, and no rescore is asked for:
 * the score does not read the status, and closing already asked for one.
 */
async function reopenPromotedJobs(wasClosed: { id: number; job_id: number }[]): Promise<number> {
	if (!wasClosed.length) return 0;
	const open = await db
		.select({ job_id: ats_postings.job_id })
		.from(ats_postings)
		.where(
			and(
				inArray(
					ats_postings.id,
					wasClosed.map((r) => r.id)
				),
				isNull(ats_postings.closed_at)
			)
		);
	const jobIds = open.map((r) => r.job_id).filter((id): id is number => id != null);
	if (!jobIds.length) return 0;
	const reopened = await db
		.update(jobs)
		.set({ status: 'hiring', date_updated: new Date() })
		.where(and(inArray(jobs.id, jobIds), eq(jobs.status, 'closed')))
		.returning({ id: jobs.id });
	return reopened.length;
}

/**
 * On a board that shows a window, a promoted posting that dropped out of it
 * can never be closed: the board no longer says anything about it, and its
 * job said "Hiring" for good. Once the posting is older than the age at which
 * an import marks a job `stale` (`SJS_MAX_JOB_AGE_DAYS`), its job gets the
 * same flag. Not `closed`: nothing here knows that it closed.
 */
/** The age at which an import marks a job `stale`; the same setting the browser import reads. */
const MAX_JOB_AGE_DAYS = Number.parseInt(process.env.SJS_MAX_JOB_AGE_DAYS ?? '', 10) || 30;

async function markDroppedOutStale(boardId: number, sweepStarted: Date): Promise<number> {
	const stale = await db.execute(sql`
    UPDATE jobs j SET status = 'stale', date_updated = now()
    FROM ats_postings ap
    WHERE ap.job_id = j.id
      AND ap.board_id = ${boardId}
      AND ap.closed_at IS NULL
      AND ap.last_seen_at < ${sweepStarted}
      AND ap.published_at < now() - make_interval(days => ${MAX_JOB_AGE_DAYS})
      AND j.status = 'hiring'`);
	return stale.rowCount ?? 0;
}

/** The board's open rows by every external id they carry, so a merged opening keeps its row. */
async function knownRows(boardId: number): Promise<KnownRows> {
	const open = await db
		.select({
			external_id: ats_postings.external_id,
			merged: sql<string[] | null>`${ats_postings.raw} -> 'merged_external_ids'`
		})
		.from(ats_postings)
		.where(and(eq(ats_postings.board_id, boardId), isNull(ats_postings.closed_at)));
	const known = new Map<string, string>();
	for (const row of open) {
		if (!Array.isArray(row.merged)) continue;
		for (const id of row.merged) if (typeof id === 'string') known.set(id, row.external_id);
	}
	// A row's own id wins over a mention in another row's merged list.
	for (const row of open) known.set(row.external_id, row.external_id);
	return known;
}

/** External ids of the board's rows, open or closed, that are past the prune's age limit. */
async function heldPastAgeLimit(boardId: number): Promise<Set<string>> {
	const rows = await db
		.select({ external_id: ats_postings.external_id })
		.from(ats_postings)
		.where(
			and(
				eq(ats_postings.board_id, boardId),
				lt(
					ats_postings.published_at,
					sql`now() - make_interval(days => ${PRUNE_PUBLISHED_AFTER_DAYS})`
				)
			)
		);
	return new Set(rows.map((r) => r.external_id));
}

/**
 * Close what the site says is closed, of the postings this fetch did not list.
 * One it says is open counts as seen, so it is not called stale for being old,
 * and the next night asks about others first. Best effort: the fetch itself
 * went well, and tomorrow asks again.
 */
async function closeByAsking(
	boardId: number,
	fetcher: AtsFetcher,
	sweepStarted: Date
): Promise<number> {
	if (!fetcher.checkPostings || !fetcher.nightlyChecks) return 0;
	const open = and(eq(ats_postings.board_id, boardId), isNull(ats_postings.closed_at));
	const closeRows = async (which: SQL | undefined) => {
		const rows = await db
			.update(ats_postings)
			.set({ closed_at: sql`now()` })
			.where(and(open, which))
			.returning({ job_id: ats_postings.job_id });
		await closePromotedJobs(rows.map((r) => r.job_id).filter((id): id is number => id != null));
		return rows.length;
	};
	let closed = await closeRows(sql`(${ats_postings.raw} ->> 'expires_at')::timestamptz < now()`);
	const { of, max } = fetcher.nightlyChecks;
	const unseen = await db
		.select({ external_id: ats_postings.external_id })
		.from(ats_postings)
		.where(
			and(
				open,
				lt(ats_postings.last_seen_at, sweepStarted),
				of === 'promoted' ? isNotNull(ats_postings.job_id) : undefined
			)
		)
		.orderBy(asc(ats_postings.last_seen_at))
		.limit(max);
	if (!unseen.length) return closed;
	try {
		const answer = await fetcher.checkPostings(unseen.map((r) => r.external_id));
		if (answer.closed.length) {
			closed += await closeRows(inArray(ats_postings.external_id, answer.closed));
		}
		if (answer.open.length) {
			await db
				.update(ats_postings)
				.set({ last_seen_at: sql`now()` })
				.where(and(open, inArray(ats_postings.external_id, answer.open)));
		}
	} catch (err) {
		console.warn(
			`[ats] Could not ask ${fetcher.provider} what closed:`,
			err instanceof Error ? err.message : err
		);
	}
	return closed;
}

async function upsertPostings(
	fetcher: AtsFetcher,
	boardId: number,
	postings: AtsPosting[],
	sweepStarted: Date,
	listsSince?: Date
) {
	// One row per id, then one row per opening: Greenhouse lists a posting once
	// per office under its own id, and those copies merge into one row.
	const byId = new Map(postings.map((p) => [p.externalId, p]));
	const cities = await cityIndex();
	const listed = mergeOfficeCopies([...byId.values()], await knownRows(boardId));
	// A posting past the prune's age limit is not inserted again (aged-out.ts).
	const kept = dropAgedOut(listed, await heldPastAgeLimit(boardId), PRUNE_PUBLISHED_AFTER_DAYS);
	const remover = await currentRemover();
	const rows = kept.map((p) => postingRow(boardId, p, cities, remover));
	const wasClosed = await closedPromotedRows(boardId);
	for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
		await db
			.insert(ats_postings)
			.values(rows.slice(i, i + UPSERT_CHUNK))
			.onConflictDoUpdate({
				target: [ats_postings.board_id, ats_postings.external_id],
				set: {
					title: sql`excluded.title`,
					company_name: sql`excluded.company_name`,
					location_text: sql`excluded.location_text`,
					city: sql`excluded.city`,
					country_code: sql`excluded.country_code`,
					country_codes: sql`excluded.country_codes`,
					region_countries: sql`excluded.region_countries`,
					locations: sql`excluded.locations`,
					work_location: sql`excluded.work_location`,
					employment_type: sql`excluded.employment_type`,
					hours_commitment: sql`excluded.hours_commitment`,
					experience_level: sql`excluded.experience_level`,
					hours_min: sql`excluded.hours_min`,
					hours_max: sql`excluded.hours_max`,
					salary_min: sql`excluded.salary_min`,
					salary_max: sql`excluded.salary_max`,
					salary_currency: sql`excluded.salary_currency`,
					salary_period: sql`excluded.salary_period`,
					department: sql`excluded.department`,
					content_text: sql`excluded.content_text`,
					apply_url: sql`excluded.apply_url`,
					source_url: sql`excluded.source_url`,
					published_at: sql`excluded.published_at`,
					provider_updated_at: sql`excluded.provider_updated_at`,
					raw: sql`excluded.raw`,
					last_seen_at: sql`now()`,
					closed_at: sql`null`
				}
			});
	}
	await reopenPromotedJobs(wasClosed);
	// Everything this fetch did not list is closed: on a complete fetch all of
	// it, on a window (`listsSince`) only what was published inside it. Older
	// postings dropped out of the window and stay until the prune.
	const closed = await db
		.update(ats_postings)
		.set({ closed_at: sql`now()` })
		.where(
			and(
				eq(ats_postings.board_id, boardId),
				isNull(ats_postings.closed_at),
				lt(ats_postings.last_seen_at, sweepStarted),
				listsSince ? gte(ats_postings.published_at, listsSince) : undefined
			)
		)
		.returning({ id: ats_postings.id, job_id: ats_postings.job_id });
	await closePromotedJobs(closed.map((c) => c.job_id).filter((id): id is number => id != null));
	const askedClosed = await closeByAsking(boardId, fetcher, sweepStarted);
	if (listsSince) await markDroppedOutStale(boardId, sweepStarted);
	// `listed` is what the board showed, the number the admin page calls
	// "listed at last fetch"; the rows written are fewer by the aged-out ones.
	return { upserted: listed.length, closed: closed.length + askedClosed };
}

/**
 * Sweep one board and record the result on its row. Never throws for the
 * board's own failure: that is recorded as the outcome. A failure to record
 * it (the disk filled mid-sweep on 2026-11-12) is logged and reported as an
 * error outcome, so neither a script nor a queue worker stops over one board.
 */
export async function sweepBoard(
	board: BoardRow,
	opts: { retry?: boolean } = {}
): Promise<BoardOutcome> {
	const fetcher = fetcherFor(board.provider);
	const startedAt = new Date();
	try {
		const res = await fetcher.fetchBoard(board.slug);
		if (res.status === 'gone') {
			await db
				.update(ats_boards)
				.set({ status: 'gone', last_fetched_at: startedAt, last_error: 'HTTP 404' })
				.where(eq(ats_boards.id, board.id));
			return { kind: 'gone' };
		}
		const { upserted, closed } = await upsertPostings(
			fetcher,
			board.id,
			res.postings,
			startedAt,
			res.listsSince
		);
		await db
			.update(ats_boards)
			.set({
				status: 'live',
				posting_count: upserted,
				consecutive_failures: 0,
				last_fetched_at: startedAt,
				last_ok_at: startedAt,
				last_error: null,
				...(res.companyName ? { company_name: res.companyName.slice(0, 255) } : {})
			})
			.where(eq(ats_boards.id, board.id));
		return { kind: 'ok', upserted, closed };
	} catch (err) {
		try {
			return await recordFailure(board, err, startedAt, opts.retry ?? false);
		} catch (recordErr) {
			console.error(`${board.provider}/${board.slug}: could not record failure:`, recordErr);
			return { kind: 'error', message: err instanceof Error ? err.message : String(err) };
		}
	}
}

/** Tell a throttled board from a closed one: the status a failure leaves the board in. */
export function statusAfterFailure(
	err: unknown,
	consecutiveFailures: number
): 'throttled' | 'closed' | 'error' {
	if (!(err instanceof AtsHttpError) || err.status !== 429) return 'error';
	const instant = err.elapsedMs < INSTANT_429_MS;
	return instant && consecutiveFailures >= CLOSED_AFTER_INSTANT_429S ? 'closed' : 'throttled';
}

/**
 * A sweep that fails counts once, however often it tried: the same-night retry
 * of a throttled board is the same sweep. Counting it closed a board on the
 * second throttled night instead of the third.
 */
export function failuresAfter(consecutiveFailures: number, retry: boolean): number {
	return retry ? Math.max(1, consecutiveFailures) : consecutiveFailures + 1;
}

async function recordFailure(
	board: BoardRow,
	err: unknown,
	at: Date,
	retry: boolean
): Promise<BoardOutcome> {
	const failures = failuresAfter(board.consecutive_failures, retry);
	const status = statusAfterFailure(err, failures);
	if (status !== 'error') {
		const http = err as AtsHttpError;
		await db
			.update(ats_boards)
			.set({
				status,
				consecutive_failures: failures,
				last_fetched_at: at,
				last_error: `HTTP 429 in ${http.elapsedMs} ms${http.retryAfterMs ? `, retry after ${http.retryAfterMs} ms` : ''}`
			})
			.where(eq(ats_boards.id, board.id));
		return status === 'closed'
			? { kind: 'closed' }
			: { kind: 'throttled', retryAfterMs: http.retryAfterMs };
	}
	const message = err instanceof Error ? err.message : String(err);
	await db
		.update(ats_boards)
		.set({
			consecutive_failures: failures,
			last_fetched_at: at,
			last_error: message.slice(0, 500)
		})
		.where(eq(ats_boards.id, board.id));
	return { kind: 'error', message };
}

/** One board by id, in the shape `sweepBoard` takes; null when it no longer exists. */
export async function loadBoard(id: number): Promise<BoardRow | null> {
	const [row] = await db
		.select({
			id: ats_boards.id,
			provider: ats_boards.provider,
			slug: ats_boards.slug,
			consecutive_failures: ats_boards.consecutive_failures
		})
		.from(ats_boards)
		.where(eq(ats_boards.id, id))
		.limit(1);
	return row ?? null;
}

/**
 * The boards a sweep visits, least recently fetched first so an interrupted
 * sweep resumes where it stopped.
 */
export async function loadBoardsToSweep(opts: {
	providers: readonly AtsProvider[];
	statuses?: readonly string[];
	limit?: number;
}): Promise<BoardRow[]> {
	let q = db
		.select({
			id: ats_boards.id,
			provider: ats_boards.provider,
			slug: ats_boards.slug,
			consecutive_failures: ats_boards.consecutive_failures
		})
		.from(ats_boards)
		.where(
			and(
				inArray(ats_boards.provider, [...opts.providers]),
				inArray(ats_boards.status, [...(opts.statuses ?? SWEEPABLE_STATUSES)])
			)
		)
		.orderBy(sql`${ats_boards.last_fetched_at} ASC NULLS FIRST`, asc(ats_boards.id))
		.$dynamic();
	if (opts.limit) q = q.limit(opts.limit);
	return await q;
}

/**
 * Free space on the disk this process runs on. In the worker container that is
 * the Docker overlay, which lives on the same volume as the dev Postgres data,
 * so it is the number that matters. The first sweep filled it to the byte.
 */
export function freeDiskGb(): number {
	const s = statfsSync('/');
	return (Number(s.bavail) * Number(s.bsize)) / 1024 ** 3;
}

/** Delete postings closed over 7 days ago, and unpromoted ones published over 120 days ago. */
export async function prunePostings(): Promise<{ closed: number; old: number }> {
	const closed = await db.execute(
		sql`DELETE FROM ats_postings WHERE closed_at < now() - make_interval(days => ${PRUNE_CLOSED_AFTER_DAYS})`
	);
	const old = await db.execute(
		sql`DELETE FROM ats_postings WHERE job_id IS NULL AND published_at < now() - make_interval(days => ${PRUNE_PUBLISHED_AFTER_DAYS})`
	);
	return { closed: closed.rowCount ?? 0, old: old.rowCount ?? 0 };
}

/** Fresh statistics after a prune or a sweep rewrote a good part of the table. */
export async function analyzePostings(): Promise<void> {
	await db.execute(sql`ANALYZE ats_postings`);
}
