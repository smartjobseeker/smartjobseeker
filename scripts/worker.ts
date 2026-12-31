/**
 * The background worker for an install of this app on its own: matching, and
 * job import from the career-site feeds.
 *
 * - the matcher loop and the `matcher` queue (`worker/matcher-loop.ts`), which
 *   score every profile's jobs;
 * - the `feed-import` queue, which runs a search task on a feed platform, and
 *   the `ats-board` queue with its nightly sweep, which keeps the corpus of
 *   career-site postings those tasks search (`worker/feed-workers.ts`);
 * - the scheduler, which queues each task's scheduled runs, and the recovery
 *   that settles runs a crash, a lost job or a stop left open.
 * - the clean-ups (`worker/housekeeping.ts`): what is kept for a set time is
 *   deleted after it, and an account is erased once its 30 days are over;
 * - the email digest of new matches, and the exchange rates and stored fits
 *   that pay and requirements are judged with.
 *
 * Browser import (a search task on a site with no public feed) is not part of
 * this repository. An install without it (`SJS_BROWSER_IMPORT` unset) does not
 * offer those sites, and the scheduler leaves a task on one alone.
 *
 *   npm run worker            # needs Postgres and Redis, as the app does
 *
 * Seed the boards once before the first sweep: `npm run ats:seed`.
 */
import { initTelemetry } from '#lib/server/monitoring/telemetry.ts';

const telemetry = initTelemetry('worker');
// With this set the worker proves every module loads and telemetry starts,
// and stops here, before anything connects.
if (process.env.SJS_WORKER_LOAD_CHECK === '1') process.exit(0);

import { dbDirect as db, queryRawDirect as queryRaw, sql } from '#lib/server/db/index.ts';
import { clearAllMatcherStates } from '#lib/server/job/matcher-state.ts';
import { HEARTBEAT_INTERVAL_MS, writeWorkerHeartbeat } from '#lib/server/ops/heartbeat.ts';
import { WorkerRuntime } from '#lib/server/worker/runtime.ts';
import { createMatchWorker, startMatcherLoop } from '#lib/server/worker/matcher-loop.ts';
import {
	createAtsBoardWorker,
	createFeedWorker,
	startAtsSweep
} from '#lib/server/worker/feed-workers.ts';
import {
	cancelChecker,
	recoverStaleRuns,
	startQueuedCheck,
	startStoppingCheck
} from '#lib/server/worker/run-recovery.ts';
import { startScheduler } from '#lib/server/worker/scheduler.ts';
import { startEmailDigest } from '#lib/server/worker/email-digest.ts';
import { startAvoidedWork } from '#lib/server/worker/avoid-work.ts';
import { startFxRefresh, startRequirementFitRefresh } from '#lib/server/worker/salary-refresh.ts';
import { startHousekeeping } from '#lib/server/worker/housekeeping.ts';

const rt = new WorkerRuntime();
const feed = createFeedWorker(rt);
const atsBoardWorker = createAtsBoardWorker(rt);
const matchWorker = createMatchWorker(rt);

async function startup(): Promise<void> {
	console.log('🚀 Starting background worker...');
	try {
		await queryRaw(sql`SELECT 1`);
		console.log('✅ Database connection verified');
	} catch (error) {
		console.error('❌ Database connection failed:', error);
		process.exit(1);
	}

	// Before any job is processed, so a resumed run is not picked up twice.
	await recoverStaleRuns();

	feed.worker.run();
	atsBoardWorker.run();

	// The heartbeat /api/health reads, as soon as the queues are taking jobs.
	await rt.periodicJobs.start({
		name: 'Worker heartbeat',
		intervalMs: HEARTBEAT_INTERVAL_MS,
		runAtStart: true,
		run: () => writeWorkerHeartbeat()
	});

	await rt.periodicJobs.start({
		name: 'Cancel checker',
		intervalMs: 5_000,
		run: cancelChecker([feed])
	});

	await startMatcherLoop(rt);
	await startScheduler(rt);
	await startEmailDigest(rt);
	await startStoppingCheck(rt);
	await startQueuedCheck(rt);
	await startFxRefresh(rt);
	await startRequirementFitRefresh(rt);
	await startAvoidedWork(rt);
	await startHousekeeping(rt);
	await startAtsSweep(rt);

	console.log('✅ [Worker] Waiting for jobs...\n');
}

async function shutdown(signal: string): Promise<void> {
	// A second signal must not run the teardown again beside the first: ending
	// the pool twice throws, and the first run is already on its way to exit.
	if (!rt.isRunning()) return;
	console.log(`\n⚠️  Received ${signal}, shutting down...`);
	rt.stop();

	const stopped = rt.periodicJobs.stopAll();
	console.log(`🛑 Stopped ${stopped.length} periodic job(s): ${stopped.join(', ')}`);
	await clearAllMatcherStates().catch(() => {});

	await Promise.all([feed.worker.close(), atsBoardWorker.close(), matchWorker.close()]);
	await db.$client.end();
	await telemetry.shutdown().catch(() => {});

	console.log('✅ Worker stopped gracefully');
	process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
	console.error('❌ [FATAL] Uncaught exception:', error);
	shutdown('uncaughtException').catch(() => process.exit(1));
});
process.on('unhandledRejection', (reason) => {
	console.error('❌ [FATAL] Unhandled promise rejection:', reason);
});

startup().catch((error) => {
	// A signal during boot ends the pool under startup's next query.
	if (!rt.isRunning()) return;
	console.error('Fatal startup error:', error);
	process.exit(1);
});
