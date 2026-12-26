/**
 * Registry for the worker's periodic background jobs.
 *
 * Adding a job used to take three edits in three places: a module-level
 * `let fooInterval` next to eleven siblings, a `setInterval` assignment
 * somewhere in `startup`, and a verbatim clear-and-null block in `shutdown`.
 * Twelve jobs made `shutdown` 140 lines of copy-paste, and the third edit is
 * the one that gets forgotten. A leaked timer keeps the process alive past
 * SIGTERM without failing anything visible enough to notice.
 *
 * A job is now one descriptor handed to one registry, and `stopAll()` clears
 * every handle the registry holds. Registered is torn down; there is no third
 * place to forget.
 */

/** How a cycle says that part of its work failed. */
export type ReportFailure = (error: unknown) => void;

/** A job whose latest cycle failed. */
export interface FailingJob {
	name: string;
	intervalMs: number;
	/** When its first failed cycle in a row ended, in ms. */
	since: number;
	/** What went wrong last, on one line. */
	error: string;
}

export interface PeriodicJob {
	/** Log label, and the registry key: two jobs may not share one. */
	name: string;
	/** Delay between ticks, in milliseconds. */
	intervalMs: number;
	/**
	 * One cycle of the job. A cycle that catches its own errors, so one failed
	 * part doesn't stop the rest, passes them to `failed`. That marks the job as
	 * failing until a cycle gets through clean, which is what the operator
	 * watchdog alerts on. A cycle that throws is marked the same way.
	 */
	run: (failed: ReportFailure) => void | Promise<void>;
	/**
	 * Run one cycle before scheduling the first tick.
	 *
	 * Sweeps that shouldn't wait a full period after a deploy want this: a
	 * daily prune would otherwise do nothing for 24h after every restart, and
	 * a worker that restarts daily would never prune at all. Pollers that only
	 * have work once something is in flight don't.
	 *
	 * `'background'` starts that first cycle without waiting for it. For a job
	 * whose first pass has no upper bound: the matcher's is as long as its
	 * backlog, and awaited at startup it kept every job registered after it
	 * (the scheduler, the stuck-run recovery, the watchdog) from starting for
	 * minutes to hours after a restart. The cycle runs through the same guard
	 * as a tick, so the timer cannot start a second one on top of it, and a
	 * failure is logged like a tick's instead of failing startup.
	 */
	runAtStart?: boolean | 'background';
}

/**
 * The error on one line, for an alert that leaves the box. The database's own
 * message rather than drizzle's around it, which quotes the query and its
 * values.
 */
function oneLine(error: unknown): string {
	const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
	const message = cause instanceof Error ? cause.message : String(cause);
	return message.split('\n')[0].slice(0, 300);
}

export class PeriodicJobs {
	private readonly failures = new Map<string, FailingJob>();
	private readonly handles = new Map<string, ReturnType<typeof setInterval>>();
	private stopped = false;

	/**
	 * Register and start one job.
	 *
	 * `null` is accepted and ignored so callers can write
	 * `await jobs.start(emailPruneJob())` where the builder returns `null` for
	 * a job its configuration disables.
	 *
	 * The two cycles have deliberately different failure semantics. A
	 * `runAtStart` cycle runs *before* the timer is registered and its failure
	 * propagates, so a first cycle that throws fails startup the way it always
	 * has rather than leaving a scheduled job behind a half-failed boot. At
	 * boot a throw usually means misconfiguration, and failing fast is right.
	 * A scheduled tick that throws is logged and the schedule continues: by
	 * then a throw is more likely transient, and killing the scheduler over one
	 * bad cycle takes eleven healthy jobs down with it.
	 *
	 * After `stopAll()` a start is ignored, first cycle included. Startup
	 * registers its jobs one await at a time, so a SIGTERM that lands while it
	 * is still booting used to stop the jobs registered so far and then watch
	 * startup register the rest: first cycles ran against a database pool
	 * shutdown had already ended, and their timers were the leak this registry
	 * exists to prevent. The second check covers a stop that arrives while the
	 * first cycle is running.
	 */
	async start(job: PeriodicJob | null): Promise<void> {
		if (!job || this.stopped) return;
		if (this.handles.has(job.name)) {
			throw new Error(`Periodic job "${job.name}" is already running`);
		}
		if (job.runAtStart === 'background') {
			const tick = this.tick(job);
			this.handles.set(job.name, setInterval(tick, job.intervalMs));
			void tick();
			return;
		}
		if (job.runAtStart) await this.cycle(job);
		if (this.stopped) return;
		this.handles.set(job.name, setInterval(this.tick(job), job.intervalMs));
	}

	/**
	 * Wrap a job's cycle so ticks can't overlap and can't throw into the void.
	 *
	 * `setInterval` fires on a schedule, not on completion, so an async cycle
	 * that outruns its interval used to start again on top of itself. Nothing
	 * here wants that: two scheduler cycles can queue the same scheduled run
	 * twice, and two matcher cycles process the same jobs. Skipping is always
	 * the right answer, so there is no opt-out.
	 *
	 * The skip is reported once per overrun rather than once per skipped tick.
	 * A cycle long enough to skip once usually skips many, and at a 5s interval
	 * a per-tick warning is twelve lines a minute; the number worth having is
	 * the total, which lands when the cycle finally returns.
	 */
	private tick(job: PeriodicJob): () => Promise<void> {
		let inFlight = false;
		let skipped = 0;

		return async () => {
			if (inFlight) {
				if (skipped === 0) {
					console.warn(
						`⏱️  [${job.name}] Cycle still running after ${job.intervalMs}ms; skipping ticks until it returns`
					);
				}
				skipped++;
				return;
			}

			inFlight = true;
			try {
				await this.cycle(job);
			} catch (err) {
				// Without this the rejection reaches process.on("unhandledRejection")
				// with no way to tell which of the twelve jobs threw.
				console.error(`❌ [${job.name}] Cycle failed:`, err);
			} finally {
				inFlight = false;
				if (skipped > 0) {
					console.warn(`⏱️  [${job.name}] Cycle finished; skipped ${skipped} tick(s) while it ran`);
					skipped = 0;
				}
			}
		};
	}

	/** Run one cycle and keep whether it failed. Rethrows what the cycle throws. */
	private async cycle(job: PeriodicJob): Promise<void> {
		let error: unknown;
		let failed = false;
		const report: ReportFailure = (err) => {
			// The first is the one to read: what follows is often its result.
			if (!failed) error = err;
			failed = true;
		};
		try {
			await job.run(report);
		} catch (err) {
			report(err);
			throw err;
		} finally {
			if (failed) {
				this.failures.set(job.name, {
					name: job.name,
					intervalMs: job.intervalMs,
					since: this.failures.get(job.name)?.since ?? Date.now(),
					error: oneLine(error)
				});
			} else {
				this.failures.delete(job.name);
			}
		}
	}

	/** The jobs whose latest cycle failed. */
	failing(): FailingJob[] {
		return [...this.failures.values()];
	}

	/** Names of the jobs currently scheduled, in registration order. */
	running(): string[] {
		return [...this.handles.keys()];
	}

	/**
	 * Clear every scheduled job and return the names stopped, so shutdown can
	 * report what it tore down. Idempotent: a second call stops nothing and
	 * returns an empty list. Final: the registry takes no job afterwards.
	 */
	stopAll(): string[] {
		this.stopped = true;
		const stopped = this.running();
		for (const handle of this.handles.values()) {
			clearInterval(handle);
		}
		this.handles.clear();
		return stopped;
	}
}
