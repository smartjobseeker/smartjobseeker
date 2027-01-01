/**
 * The career-site feeds in the background (planning/ATS-FEEDS.md in the ops
 * repo): the worker that runs a feed search task, the worker that sweeps one
 * board into the corpus, and the nightly tick that fills the board queue.
 */
import { DelayedError, Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { createTurns } from '#lib/server/utils/slots.ts';
import { runFeedImport } from '#lib/server/feed/feed-run.ts';
import {
	ATS_BOARD_CONCURRENCY,
	nightlySweepTick,
	processAtsBoardJob,
	SWEEP_HOUR_UTC,
	SWEEP_TICK_MS
} from '#lib/server/ats/sweep-job.ts';
import {
	ATS_BOARD_QUEUE,
	type AtsBoardJobData,
	type AtsBoardJobResult
} from '#lib/server/queue/ats-board-queue.ts';
import { cancelUnpaidRun } from '#lib/server/import-tasks/unpaid-run.ts';
import { asBackgroundWork } from '#lib/server/llm/background-work.ts';
import { importErrorStatus } from '#lib/server/import-runs/run-status.ts';
import { laneCount } from './lanes.ts';
import { MAX_STALLS } from './restart-recovery.ts';
import {
	handleRunJobFailed,
	type ActiveRuns,
	type RunJobData,
	type RunJobResult
} from './run-recovery.ts';
import { isBenignWorkerError, type WorkerRuntime } from './runtime.ts';

/** One feed import of an account at a time; its next one is tried again this much later. */
const feedTurns = createTurns(1);
const TURN_RETRY_MS = 15_000;

async function taskAccount(searchTaskId: number): Promise<string | null> {
	const [row] = await db
		.select({ userId: profiles.user_id })
		.from(search_tasks)
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.where(eq(search_tasks.id, searchTaskId));
	return row?.userId ?? null;
}

/**
 * The `feed-import` worker. A search task on a feed platform
 * (`job_platforms.fetch_mode = 'feed'`): no browser, the run queries the ATS
 * corpus and promotes its hits through upsertJob. Its own queue so a feed run
 * never waits behind a browser session, and so the cancel checker can address
 * it.
 *
 * How many go at once is a setting, two by default, and never two of one
 * account, so that nobody holds up everybody else. A feed run is a corpus
 * query and then model calls for the postings it promotes, so more lanes cost
 * provider rate, not CPU. Two lanes are plenty for a handful of accounts; at a
 * few hundred the day's feed runs add up to hours of work and bunch up at the
 * popular hours, which is when to raise it. The active runs are tracked by the
 * processor itself, per job, so the cancel checker can stop any of them.
 *
 * Created with `autorun: false`: call `run()` once stale runs are recovered.
 */
export function createFeedWorker(rt: WorkerRuntime): {
	worker: Worker<RunJobData, RunJobResult>;
	active: ActiveRuns;
} {
	const active: ActiveRuns = new Map();
	const worker = new Worker<RunJobData, RunJobResult>(
		'feed-import',
		async (job, token, signal) => {
			const jobId = job.id!;
			console.log(
				`\n📡 [Feed Import] Processing job ${jobId}: search ${job.data.searchTaskId}, run ${job.data.runId}`
			);
			if (await cancelUnpaidRun(job.data.runId)) return { jobsProcessed: 0 };
			const owner = await taskAccount(job.data.searchTaskId);
			const leave = owner ? feedTurns.enter(owner) : () => {};
			if (!leave) {
				await job.moveToDelayed(Date.now() + TURN_RETRY_MS, token);
				throw new DelayedError();
			}
			active.set(jobId, { runId: job.data.runId, jobId });
			try {
				return await asBackgroundWork(() => runFeedImport(job.data, signal ?? undefined));
			} finally {
				active.delete(jobId);
				leave();
			}
		},
		{
			connection: rt.connection,
			concurrency: laneCount(process.env.SJS_FEED_IMPORT_CONCURRENCY, 2),
			maxStalledCount: MAX_STALLS,
			autorun: false
		}
	);

	worker.on('completed', (job, result) => {
		console.log(`✅ [Feed Import] Job ${job.id} completed: ${result.jobsProcessed} jobs`);
	});

	worker.on('failed', async (job, error) => {
		console.error(`❌ [Feed Import] Job ${job?.id} failed:`, error.message);
		await handleRunJobFailed(job, error, importErrorStatus);
	});

	worker.on('error', (error) => {
		if (isBenignWorkerError(error)) return;
		console.error('[Feed Import] Worker error:', error);
	});

	return { worker, active };
}

/**
 * The `ats-board` worker: one job per career-site board, fetch its public feed
 * and upsert the postings into the corpus the feed tasks search. Three boards
 * in flight, a gap per provider, filled nightly by `startAtsSweep` and on
 * demand from the admin page. Failures are recorded on the board row; a job
 * only fails when the database itself is unreachable.
 *
 * Created with `autorun: false`.
 */
export function createAtsBoardWorker(
	rt: WorkerRuntime
): Worker<AtsBoardJobData, AtsBoardJobResult> {
	const worker = new Worker<AtsBoardJobData, AtsBoardJobResult>(
		ATS_BOARD_QUEUE,
		processAtsBoardJob,
		{
			connection: rt.connection,
			concurrency: ATS_BOARD_CONCURRENCY,
			autorun: false
		}
	);

	worker.on('completed', (job, result) => {
		if (job.data.kind === 'sweep') console.log(`📡 [ATS Board] Sweep request: ${result.detail}`);
	});

	worker.on('failed', (job, error) => {
		console.error(`❌ [ATS Board] Job ${job?.id} failed:`, error.message);
	});

	worker.on('error', (error) => {
		if (isBenignWorkerError(error)) return;
		console.error('[ATS Board] Worker error:', error);
	});

	return worker;
}

/**
 * Fill the ats-board queue with every career-site board once a night. The
 * tick is cheap (two counts) and decides from the boards' own timestamps, so a
 * restart neither repeats nor skips the sweep; see `ats/sweep-job.ts`.
 */
export async function startAtsSweep(rt: WorkerRuntime): Promise<void> {
	if (SWEEP_HOUR_UTC < 0) {
		console.log('📡 [ATS sweep] Nightly sweep disabled (SJS_ATS_SWEEP_HOUR_UTC=-1)');
		return;
	}
	console.log(`📡 [ATS sweep] Nightly sweep at ${String(SWEEP_HOUR_UTC).padStart(2, '0')}:00 UTC`);
	await rt.periodicJobs.start({
		name: 'ATS sweep',
		intervalMs: SWEEP_TICK_MS,
		runAtStart: true,
		run: (failed) => nightlySweepTick(undefined, failed)
	});
}
