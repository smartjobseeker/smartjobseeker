import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeriodicJobs } from '../periodic-jobs.js';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('PeriodicJobs.start', () => {
	it('schedules the job on its interval', async () => {
		const jobs = new PeriodicJobs();
		const run = vi.fn();

		await jobs.start({ name: 'prune', intervalMs: 1000, run });

		expect(run).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(3000);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('runs one cycle before scheduling when runAtStart is set', async () => {
		const jobs = new PeriodicJobs();
		const calls: string[] = [];

		await jobs.start({
			name: 'fx',
			intervalMs: 1000,
			runAtStart: true,
			run: () => {
				calls.push('cycle');
			}
		});

		// The immediate cycle already happened; the timer has fired nothing yet.
		expect(calls).toEqual(['cycle']);
		await vi.advanceTimersByTimeAsync(1000);
		expect(calls).toEqual(['cycle', 'cycle']);
	});

	it('does not wait for a background first cycle, and never runs a second on top of it', async () => {
		const jobs = new PeriodicJobs();
		let release!: () => void;
		const run = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				})
		);
		vi.spyOn(console, 'warn').mockImplementation(() => {});

		// Returns while the first cycle is still running.
		await jobs.start({ name: 'matcher', intervalMs: 1000, runAtStart: 'background', run });
		expect(run).toHaveBeenCalledTimes(1);
		expect(jobs.running()).toEqual(['matcher']);

		// Ticks that land during the first cycle are skipped, not stacked.
		await vi.advanceTimersByTimeAsync(3000);
		expect(run).toHaveBeenCalledTimes(1);

		release();
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('logs a failed background first cycle and keeps the schedule', async () => {
		const jobs = new PeriodicJobs();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const run = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);

		await expect(
			jobs.start({ name: 'matcher', intervalMs: 1000, runAtStart: 'background', run })
		).resolves.toBeUndefined();
		await vi.advanceTimersByTimeAsync(0);
		expect(error).toHaveBeenCalledWith(expect.stringContaining('[matcher]'), expect.any(Error));

		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('awaits an async runAtStart cycle before returning', async () => {
		const jobs = new PeriodicJobs();
		let finished = false;

		await jobs.start({
			name: 'matcher',
			intervalMs: 1000,
			runAtStart: true,
			run: async () => {
				await Promise.resolve();
				finished = true;
			}
		});

		expect(finished).toBe(true);
	});

	it('propagates a failing first cycle and schedules nothing', async () => {
		const jobs = new PeriodicJobs();
		const run = vi.fn(() => {
			throw new Error('no database');
		});

		await expect(
			jobs.start({ name: 'scheduler', intervalMs: 1000, runAtStart: true, run })
		).rejects.toThrow('no database');

		// Startup dies rather than leaving a timer behind a half-failed boot.
		expect(jobs.running()).toEqual([]);
		await vi.advanceTimersByTimeAsync(5000);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('ignores a null job so a disabled builder needs no caller-side branch', async () => {
		const jobs = new PeriodicJobs();

		await jobs.start(null);

		expect(jobs.running()).toEqual([]);
	});

	it('rejects a duplicate name rather than leaking the first timer', async () => {
		const jobs = new PeriodicJobs();
		const first = vi.fn();
		const second = vi.fn();

		await jobs.start({ name: 'prune', intervalMs: 1000, run: first });
		await expect(jobs.start({ name: 'prune', intervalMs: 1000, run: second })).rejects.toThrow(
			'Periodic job "prune" is already running'
		);

		// The original is still the one scheduled, and still stoppable.
		await vi.advanceTimersByTimeAsync(1000);
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).not.toHaveBeenCalled();
		expect(jobs.stopAll()).toEqual(['prune']);
	});
});

describe('PeriodicJobs tick failures', () => {
	it('logs a rejected cycle against its job name and keeps the schedule', async () => {
		const jobs = new PeriodicJobs();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const boom = new Error('connection reset');
		const run = vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(undefined);

		await jobs.start({ name: 'FX rates', intervalMs: 100, run });
		await vi.advanceTimersByTimeAsync(200);

		// One bad cycle does not unschedule the job.
		expect(run).toHaveBeenCalledTimes(2);
		expect(error).toHaveBeenCalledTimes(1);
		expect(error.mock.calls[0][0]).toBe('❌ [FX rates] Cycle failed:');
		expect(error.mock.calls[0][1]).toBe(boom);
	});

	it('catches a synchronous throw too', async () => {
		const jobs = new PeriodicJobs();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		await jobs.start({
			name: 'Email prune',
			intervalMs: 100,
			run: () => {
				throw new Error('bad query');
			}
		});
		await vi.advanceTimersByTimeAsync(300);

		expect(error).toHaveBeenCalledTimes(3);
		expect(error.mock.calls[0][0]).toBe('❌ [Email prune] Cycle failed:');
	});

	it('clears in-flight state after a failure so the next tick still runs', async () => {
		const jobs = new PeriodicJobs();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const run = vi.fn().mockRejectedValue(new Error('nope'));

		await jobs.start({ name: 'Account erasure', intervalMs: 100, run });
		await vi.advanceTimersByTimeAsync(500);

		expect(run).toHaveBeenCalledTimes(5);
	});
});

describe('PeriodicJobs tick overlap', () => {
	/** A job whose cycle hangs until the returned `release` is called. */
	function hangingJob() {
		const started = vi.fn();
		let release!: () => void;
		return {
			started,
			release: () => release(),
			run: () => {
				started();
				return new Promise<void>((resolve) => {
					release = resolve;
				});
			}
		};
	}

	it('skips ticks while a cycle is still running instead of stacking them', async () => {
		const jobs = new PeriodicJobs();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const job = hangingJob();

		await jobs.start({ name: 'Matcher', intervalMs: 100, run: job.run });

		await vi.advanceTimersByTimeAsync(100);
		expect(job.started).toHaveBeenCalledTimes(1);

		// Three more ticks fire while the first cycle is still hanging.
		await vi.advanceTimersByTimeAsync(300);
		expect(job.started).toHaveBeenCalledTimes(1);

		// One warning for the overrun, not one per skipped tick.
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toContain('[Matcher] Cycle still running after 100ms');

		job.release();
		await vi.advanceTimersByTimeAsync(0);

		expect(warn).toHaveBeenCalledTimes(2);
		expect(warn.mock.calls[1][0]).toContain('skipped 3 tick(s)');

		// Back to normal scheduling once the long cycle returns.
		await vi.advanceTimersByTimeAsync(100);
		expect(job.started).toHaveBeenCalledTimes(2);

		jobs.stopAll();
	});

	it('resets the skip counter so a later overrun reports its own total', async () => {
		const jobs = new PeriodicJobs();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const job = hangingJob();

		await jobs.start({ name: 'Scheduler', intervalMs: 100, run: job.run });

		await vi.advanceTimersByTimeAsync(300); // cycle 1 starts, 2 ticks skipped
		job.release();
		await vi.advanceTimersByTimeAsync(0);
		expect(warn.mock.calls[1][0]).toContain('skipped 2 tick(s)');

		await vi.advanceTimersByTimeAsync(500); // cycle 2 starts, 4 ticks skipped
		job.release();
		await vi.advanceTimersByTimeAsync(0);
		expect(warn.mock.calls[3][0]).toContain('skipped 4 tick(s)');

		jobs.stopAll();
	});

	it('stays quiet when cycles finish inside their interval', async () => {
		const jobs = new PeriodicJobs();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const run = vi.fn(async () => {});

		await jobs.start({ name: 'Cancel checker', intervalMs: 100, run });
		await vi.advanceTimersByTimeAsync(500);

		expect(run).toHaveBeenCalledTimes(5);
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('PeriodicJobs.stopAll', () => {
	it('clears every registered job', async () => {
		const jobs = new PeriodicJobs();
		const a = vi.fn();
		const b = vi.fn();

		await jobs.start({ name: 'a', intervalMs: 1000, run: a });
		await jobs.start({ name: 'b', intervalMs: 500, run: b });

		expect(jobs.stopAll()).toEqual(['a', 'b']);

		await vi.advanceTimersByTimeAsync(10_000);
		expect(a).not.toHaveBeenCalled();
		expect(b).not.toHaveBeenCalled();
		expect(jobs.running()).toEqual([]);
	});

	it('is safe to call twice (SIGINT then SIGTERM)', async () => {
		const jobs = new PeriodicJobs();
		await jobs.start({ name: 'a', intervalMs: 1000, run: vi.fn() });

		expect(jobs.stopAll()).toEqual(['a']);
		expect(jobs.stopAll()).toEqual([]);
	});

	it('ignores a job started after it, first cycle included', async () => {
		const jobs = new PeriodicJobs();
		const run = vi.fn();
		jobs.stopAll();

		await jobs.start({ name: 'a', intervalMs: 1000, run, runAtStart: true });

		await vi.advanceTimersByTimeAsync(5000);
		expect(run).not.toHaveBeenCalled();
		expect(jobs.running()).toEqual([]);
	});

	it('schedules nothing when it lands during a first cycle', async () => {
		const jobs = new PeriodicJobs();
		let finishFirstCycle = () => {};
		const run = vi.fn(() => new Promise<void>((resolve) => (finishFirstCycle = resolve)));

		const starting = jobs.start({ name: 'a', intervalMs: 1000, run, runAtStart: true });
		jobs.stopAll();
		finishFirstCycle();
		await starting;

		await vi.advanceTimersByTimeAsync(5000);
		expect(run).toHaveBeenCalledTimes(1);
		expect(jobs.running()).toEqual([]);
	});
});

describe('PeriodicJobs.failing', () => {
	it('keeps a job that reported a failure until a cycle gets through clean', async () => {
		vi.setSystemTime(1_000_000);
		const jobs = new PeriodicJobs();
		const outcomes = ['bad', 'worse', null];
		await jobs.start({
			name: 'erasure',
			intervalMs: 1000,
			runAtStart: true,
			run: (failed) => {
				const outcome = outcomes.shift();
				if (outcome) failed(new Error(outcome));
			}
		});
		expect(jobs.failing()).toEqual([
			{ name: 'erasure', intervalMs: 1000, since: 1_000_000, error: 'bad' }
		]);

		// Still failing: the latest error, and the time it began.
		await vi.advanceTimersByTimeAsync(1000);
		expect(jobs.failing()).toMatchObject([{ since: 1_000_000, error: 'worse' }]);

		await vi.advanceTimersByTimeAsync(1000);
		expect(jobs.failing()).toEqual([]);
	});

	it('counts a cycle that throws', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const jobs = new PeriodicJobs();
		await jobs.start({
			name: 'sweep',
			intervalMs: 1000,
			run: () => {
				throw new Error('boom');
			}
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect(jobs.failing()).toMatchObject([{ name: 'sweep', error: 'boom' }]);
	});

	it("passes on the database's own message, not the query with its values", async () => {
		const jobs = new PeriodicJobs();
		await jobs.start({
			name: 'prune',
			intervalMs: 1000,
			runAtStart: true,
			run: (failed) =>
				failed(
					new Error('Failed query: delete from x where email = $1\nparams: alex@example.com', {
						cause: new Error('deadlock detected')
					})
				)
		});
		expect(jobs.failing()[0].error).toBe('deadlock detected');
	});
});
