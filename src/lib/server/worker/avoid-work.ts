/**
 * Checks the jobs already in a list against the kinds of work its owner doesn't
 * want, after one is added in Job Preferences (job/avoid-work-store.ts). A page
 * save cannot wait for it: the fullest list is 1,700 jobs, a minute and a half.
 */
import { judgeAvoidedWork } from '#lib/server/job/avoid-work-store.ts';
import { refreshPreferenceFit } from '#lib/server/job/preference-fit-store.ts';
import type { ReportFailure } from './periodic-jobs.ts';
import type { WorkerRuntime } from './runtime.ts';

const INTERVAL_MS = 20_000;

/** Few enough that the list visibly fills in, newest jobs first. */
const BATCH = 100;

/**
 * A posting that failed this often is left alone for a while, so that a few that
 * always fail don't hold up the rest. Not for good: when Jev is down every
 * posting fails, and those have to be asked about once it is back.
 */
const MAX_TRIES = 3;
const LEFT_ALONE_MS = 60 * 60 * 1000;

/** One pass: batches until nothing is open or something is wrong. */
export function avoidedWorkSweep(isRunning: () => boolean) {
	const tries = new Map<number, { failed: number; last: number }>();

	return async (reportFailure: ReportFailure): Promise<void> => {
		while (isRunning()) {
			for (const [id, { last }] of tries) {
				if (Date.now() - last >= LEFT_ALONE_MS) tries.delete(id);
			}
			const except = [...tries].filter(([, t]) => t.failed >= MAX_TRIES).map(([id]) => id);
			const { judged, failed, error } = await judgeAvoidedWork({ limit: BATCH, except });
			for (const id of failed) {
				tries.set(id, { failed: (tries.get(id)?.failed ?? 0) + 1, last: Date.now() });
			}
			if (judged.length > 0) {
				await refreshPreferenceFit({ matchIds: judged });
				console.log(`🚫 [Avoided work] Checked ${judged.length} job(s)`);
			}
			if (error) {
				reportFailure(error);
				console.error(
					`❌ [Avoided work] ${failed.length} job(s) not checked:`,
					error instanceof Error ? error.message : String(error)
				);
				return;
			}
			if (judged.length < BATCH) return;
		}
	};
}

export async function startAvoidedWork(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Avoided work',
		intervalMs: INTERVAL_MS,
		runAtStart: 'background',
		run: avoidedWorkSweep(() => rt.isRunning())
	});
}
