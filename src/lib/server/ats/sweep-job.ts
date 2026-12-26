/**
 * The ATS sweep as worker jobs: the `ats-board` queue's processor and the
 * nightly tick that fills it (planning/ATS-FEEDS.md, Phase 1).
 *
 * The nightly tick runs every 15 minutes and does nothing until the hour
 * `SJS_ATS_SWEEP_HOUR_UTC` (default 2) comes round and the corpus is a day
 * old; then it checks the free disk, prunes, and puts every live and
 * throttled board on the queue, interleaved by provider so the per-provider
 * gap rarely binds with three boards in flight. Whether a sweep is due is read
 * off `ats_boards.last_fetched_at` rather than kept as state: a worker that
 * restarts mid-sweep, or three times a night, neither repeats the sweep nor
 * forgets it.
 *
 * The processor sweeps one board per job, three at a time, and keeps the
 * provider's gap by sleeping in the slot. That sleep is at most 500 ms against
 * a fetch of a second or more, so it costs little; the sleep the plan warns
 * against holding a slot across is a 429 backoff, which this never does: a
 * throttled board is marked, re-queued once after its Retry-After, and the
 * slot moves on.
 */
import type { Job } from 'bullmq';
import { dbDirect as db, sql } from '#lib/server/db/index.ts';
import {
	clearFailedAtsBoardJobs,
	enqueueAtsBoard,
	enqueueAtsBoards,
	getAtsBoardQueueStats,
	type AtsBoardJobData,
	type AtsBoardJobResult
} from '#lib/server/queue/ats-board-queue.ts';
import { ATS_PROVIDERS, PROVIDER_DELAY_MS, type AtsProvider } from './index.js';
import {
	analyzePostings,
	freeDiskGb,
	loadBoard,
	loadBoardsToSweep,
	MIN_FREE_GB,
	prunePostings,
	sweepBoard,
	type BoardRow
} from './sweep.js';

export const ATS_BOARD_CONCURRENCY = 3;
export const SWEEP_TICK_MS = 15 * 60 * 1000;
/** A corpus fetched less than this long ago is not due; a night is 24 h, with slack for a slow sweep. */
export const SWEEP_DUE_AFTER_HOURS = 20;
/** The sweep hour; `-1` disables the nightly sweep (the queue still serves "sweep now"). */
export const SWEEP_HOUR_UTC = parseInt(process.env.SJS_ATS_SWEEP_HOUR_UTC ?? '2', 10);
/** A throttled board is retried once after its Retry-After, within these bounds. */
const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 15 * 60_000;

// ---------------------------------------------------------------------------
// Per-provider pacing
// ---------------------------------------------------------------------------

const nextAllowedAt = new Map<string, number>();

/** Wait for the provider's gap since its last request, then claim the next one. */
export async function paceProvider(provider: string, now = Date.now()): Promise<number> {
	const gap = PROVIDER_DELAY_MS[provider as AtsProvider] ?? 500;
	const at = Math.max(now, nextAllowedAt.get(provider) ?? 0);
	nextAllowedAt.set(provider, at + gap);
	const wait = at - now;
	if (wait > 0) await new Promise((r) => setTimeout(r, wait));
	return wait;
}

/** Test seam. */
export function resetPacing() {
	nextAllowedAt.clear();
}

// ---------------------------------------------------------------------------
// Is a sweep due?
// ---------------------------------------------------------------------------

export interface SweepDueInput {
	now: Date;
	sweepHourUtc: number;
	/** Boards a sweep would visit. */
	sweepable: number;
	/** Of those, fetched within `SWEEP_DUE_AFTER_HOURS`. */
	fetchedRecently: number;
	/** Jobs waiting on the queue. */
	waiting: number;
}

/**
 * Due within the sweep hour, when most of the corpus is older than a day and
 * nothing is queued. "Most" rather than "all": a board swept by hand in the
 * afternoon must not postpone the night's sweep, and a handful of boards the
 * last sweep never reached must not trigger a second one.
 */
export function sweepIsDue(i: SweepDueInput): { due: boolean; reason: string } {
	if (i.sweepHourUtc < 0) return { due: false, reason: 'nightly sweep disabled' };
	if (i.now.getUTCHours() !== i.sweepHourUtc) return { due: false, reason: 'not the sweep hour' };
	if (i.waiting > 0) return { due: false, reason: `${i.waiting} boards still queued` };
	if (i.sweepable === 0) return { due: false, reason: 'no boards' };
	if (i.fetchedRecently * 2 > i.sweepable) {
		return { due: false, reason: `${i.fetchedRecently} of ${i.sweepable} boards fetched today` };
	}
	return {
		due: true,
		reason: `${i.sweepable - i.fetchedRecently} of ${i.sweepable} boards a day old`
	};
}

/** Boards round-robin by provider, so three in flight are rarely the same provider. */
export function interleaveByProvider<T extends { provider: string }>(boards: T[]): T[] {
	const byProvider = new Map<string, T[]>();
	for (const b of boards)
		(byProvider.get(b.provider) ?? byProvider.set(b.provider, []).get(b.provider)!).push(b);
	const lists = [...byProvider.values()];
	const out: T[] = [];
	for (let i = 0; out.length < boards.length; i++) {
		for (const list of lists) if (i < list.length) out.push(list[i]);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Filling the queue
// ---------------------------------------------------------------------------

export class SweepRefused extends Error {}

/**
 * Prune, check the disk, and queue every sweepable board of the providers
 * given. Shared by the nightly tick and an admin's "sweep now".
 */
export async function enqueueSweep(
	providers: readonly AtsProvider[],
	triggeredBy: 'sweep' | 'admin',
	log: (line: string) => void = console.log
): Promise<number> {
	const free = freeDiskGb();
	if (free < MIN_FREE_GB) {
		throw new SweepRefused(
			`${free.toFixed(1)} GB free, under the ${MIN_FREE_GB} GB a sweep wants. Not sweeping.`
		);
	}
	const pruned = await prunePostings();
	if (pruned.closed || pruned.old) {
		log(`🧹 [ATS sweep] Pruned ${pruned.closed} closed and ${pruned.old} old postings`);
		await analyzePostings();
	}
	await clearFailedAtsBoardJobs();
	const boards = interleaveByProvider(await loadBoardsToSweep({ providers }));
	const queued = await enqueueAtsBoards(boards, triggeredBy);
	log(
		`📡 [ATS sweep] Queued ${queued} boards (${providers.join(', ')}), ${free.toFixed(1)} GB free, triggered by ${triggeredBy}`
	);
	return queued;
}

export async function sweepableCounts(): Promise<{ sweepable: number; fetchedRecently: number }> {
	const result = await db.execute(
		sql`SELECT count(*)::int AS sweepable,
		           count(*) FILTER (WHERE last_fetched_at > now() - make_interval(hours => ${SWEEP_DUE_AFTER_HOURS}))::int AS fetched_recently
		    FROM ats_boards WHERE status IN ('live', 'throttled')`
	);
	const row = result.rows[0] as { sweepable: number; fetched_recently: number } | undefined;
	return { sweepable: row?.sweepable ?? 0, fetchedRecently: row?.fetched_recently ?? 0 };
}

/** The night's sweep that was refused, until the boards have been fetched after all. */
let refused: SweepRefused | null = null;

/**
 * One tick of the nightly job. A sweep it refuses is reported to `failed`, and
 * again on every tick outside the sweep hour: those have nothing to do, and a
 * clean one would tell the operator the problem is over.
 */
export async function nightlySweepTick(
	now = new Date(),
	failed: (error: unknown) => void = () => {}
): Promise<void> {
	const [counts, stats] = await Promise.all([sweepableCounts(), getAtsBoardQueueStats()]);
	const verdict = sweepIsDue({
		now,
		sweepHourUtc: SWEEP_HOUR_UTC,
		sweepable: counts.sweepable,
		fetchedRecently: counts.fetchedRecently,
		waiting: stats.waiting + stats.delayed
	});
	if (!verdict.due) {
		if (counts.fetchedRecently * 2 > counts.sweepable) refused = null;
		if (refused) failed(refused);
		return;
	}
	console.log(`📡 [ATS sweep] Due: ${verdict.reason}`);
	try {
		await enqueueSweep(ATS_PROVIDERS, 'sweep');
		refused = null;
	} catch (err) {
		if (err instanceof SweepRefused) {
			refused = err;
			console.error(`❌ [ATS sweep] ${err.message}`);
			failed(err);
			return;
		}
		throw err;
	}
}

// ---------------------------------------------------------------------------
// The processor
// ---------------------------------------------------------------------------

function clampRetry(retryAfterMs: number | null): number {
	return Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, retryAfterMs ?? RETRY_MIN_MS));
}

async function processBoard(
	data: Extract<AtsBoardJobData, { kind: 'board' }>
): Promise<AtsBoardJobResult> {
	const board: BoardRow | null = await loadBoard(data.boardId);
	if (!board) return { kind: 'board', detail: 'board no longer exists' };
	await paceProvider(board.provider);
	const outcome = await sweepBoard(board, { retry: data.retry });
	if (outcome.kind === 'throttled' && !data.retry) {
		// Once, after the provider's own Retry-After. The board keeps its
		// `throttled` status until a fetch succeeds, and the next sweep retries
		// it anyway, so one is enough.
		await enqueueAtsBoard(board, data.triggeredBy, {
			retry: true,
			delayMs: clampRetry(outcome.retryAfterMs)
		});
	}
	const detail =
		outcome.kind === 'ok'
			? `ok: ${outcome.upserted} postings, ${outcome.closed} closed`
			: outcome.kind === 'error'
				? `error: ${outcome.message}`
				: outcome.kind;
	return { kind: 'board', detail };
}

async function processSweep(
	data: Extract<AtsBoardJobData, { kind: 'sweep' }>
): Promise<AtsBoardJobResult> {
	const providers = data.provider ? [data.provider as AtsProvider] : ATS_PROVIDERS;
	try {
		const queued = await enqueueSweep(providers, data.triggeredBy);
		return { kind: 'sweep', detail: `${queued} boards queued` };
	} catch (err) {
		if (err instanceof SweepRefused) return { kind: 'sweep', detail: `refused: ${err.message}` };
		throw err;
	}
}

export async function processAtsBoardJob(
	job: Job<AtsBoardJobData, AtsBoardJobResult>
): Promise<AtsBoardJobResult> {
	return job.data.kind === 'sweep' ? processSweep(job.data) : processBoard(job.data);
}
