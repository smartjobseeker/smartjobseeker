/**
 * A demo's scheduled searches count against its link's run limit.
 *
 * Worth pinning: they run on the browser of whoever made the link, and the Run
 * button's limit is no limit if a schedule goes past it. Runs on fake tables:
 * what the cycle writes is what is checked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	isDemo: true,
	maxRuns: 2 as number | null,
	runs: 0,
	due: [] as Record<string, unknown>[],
	updates: [] as Record<string, unknown>[],
	queued: [] as number[]
}));

vi.mock('#lib/server/db/index.ts', async () => {
	const drizzle = await vi.importActual<object>('drizzle-orm');
	const insert = () => ({
		values: () => ({ returning: async () => [{ id: ++state.runs }] })
	});
	return {
		...drizzle,
		dbDirect: {
			transaction: async (work: (tx: unknown) => Promise<unknown>) => work({ insert }),
			query: {
				search_tasks: { findMany: async () => state.due },
				users: { findFirst: async () => ({ is_demo: state.isDemo, timezone: 'UTC' }) }
			},
			update: () => ({
				set: (values: Record<string, unknown>) => {
					state.updates.push(values);
					return { where: async () => {} };
				}
			})
		}
	};
});
// The lock and what it finds: `import-tasks/task-lock-db.test.ts`.
vi.mock('#lib/server/import-tasks/task-lock.ts', () => ({
	lockTask: async () => null,
	unfinishedRuns: async () => []
}));
// The real one counts on the demo link: `demo/__tests__/run-cap-db.test.ts`.
vi.mock('#lib/server/demo/run-cap.ts', () => ({
	takeDemoRun: async () =>
		state.maxRuns === null || state.runs < state.maxRuns
			? { taken: true }
			: { taken: false, max: state.maxRuns }
}));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: true }),
	describeSpendBlock: () => ''
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: 1000 })
}));
vi.mock('#lib/server/config.ts', () => ({ config: { browserImport: true } }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getActiveJobForSearch: async () => null,
	getWaitingJobForSearch: async () => null,
	addScrapeJob: async (job: { searchTaskId: number }) => {
		state.queued.push(job.searchTaskId);
		return { id: 'job' };
	}
}));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: vi.fn() }));

import { startScheduler } from '../scheduler.ts';
import type { WorkerRuntime } from '../runtime.ts';

const task = (id: number) => ({
	id,
	platform_id: 1,
	search_url: 'https://jobs.example.com',
	schedule_interval_hours: 24,
	schedule_preferred_hour: 9,
	profile: { user_id: 'user-1', location_timezone: null, browser_timezone: null },
	job_platform: { name: 'Example Board', status: 'published', fetch_mode: 'browser' }
});

/** One cycle, as the periodic job runs it. */
async function cycle() {
	await startScheduler({
		isRunning: () => true,
		periodicJobs: { start: (job: { run: () => Promise<void> }) => job.run() }
	} as unknown as WorkerRuntime);
}

beforeEach(() => {
	Object.assign(state, { isDemo: true, maxRuns: 2, runs: 0, updates: [], queued: [] });
	state.due = [task(1), task(2), task(3)];
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('a due search of a demo account', () => {
	it('runs until the link’s limit is reached, also within one cycle', async () => {
		await cycle();
		expect(state.queued).toEqual([1, 2]);
	});

	it('is moved to its next slot past the limit, and gets no run', async () => {
		state.runs = 2;
		state.due = [task(1)];
		await cycle();
		expect(state.queued).toEqual([]);
		expect(state.runs).toBe(2);
		expect(state.updates).toEqual([{ next_scheduled_run: expect.any(Date) }]);
	});

	it('runs when the link sets no limit', async () => {
		state.maxRuns = null;
		await cycle();
		expect(state.queued).toEqual([1, 2, 3]);
	});

	it('is not limited for an account that is no demo', async () => {
		Object.assign(state, { isDemo: false, runs: 50 });
		await cycle();
		expect(state.queued).toEqual([1, 2, 3]);
	});
});
