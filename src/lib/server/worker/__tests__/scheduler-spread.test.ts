/**
 * The scheduler stamps the next run of a browser import some time after its
 * hour, and that of a feed import on it, whether the task ran or was put off.
 * Runs on fake tables: what the cycle writes is what is checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	credits: 1000,
	due: [] as Record<string, unknown>[],
	updates: [] as Record<string, unknown>[]
}));

vi.mock('#lib/server/db/index.ts', async () => {
	const drizzle = await vi.importActual<object>('drizzle-orm');
	const insert = () => ({ values: () => ({ returning: async () => [{ id: 1 }] }) });
	return {
		...drizzle,
		dbDirect: {
			transaction: async (work: (tx: unknown) => Promise<unknown>) => work({ insert }),
			query: {
				search_tasks: { findMany: async () => state.due },
				users: { findFirst: async () => ({ is_demo: false, timezone: 'UTC' }) }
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
vi.mock('#lib/server/demo/run-cap.ts', () => ({ takeDemoRun: async () => ({ taken: true }) }));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: true }),
	describeSpendBlock: () => ''
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: state.credits })
}));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getActiveJobForSearch: async () => null,
	getWaitingJobForSearch: async () => null,
	addScrapeJob: async () => ({ id: 'job' })
}));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: vi.fn() }));

import { startScheduler } from '../scheduler.ts';
import type { WorkerRuntime } from '../runtime.ts';

/** The next run a cycle writes for one due task. */
async function nextRun(fetch_mode: string) {
	state.updates = [];
	state.due = [
		{
			id: 1,
			platform_id: 1,
			search_url: 'https://jobs.example.com',
			schedule_interval_hours: 24,
			schedule_preferred_hour: 9,
			profile: { user_id: 'user-1', location_timezone: null, browser_timezone: null },
			job_platform: { name: 'Example Board', status: 'published', fetch_mode }
		}
	];
	await startScheduler({
		isRunning: () => true,
		periodicJobs: { start: (job: { run: () => Promise<void> }) => job.run() }
	} as unknown as WorkerRuntime);
	return state.updates.find((u) => u.next_scheduled_run)?.next_scheduled_run;
}

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-01-15T09:31:00Z') });
	vi.spyOn(Math, 'random').mockReturnValue(0.5);
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe.each([
	['that ran', 1000],
	['put off for lack of credits', 0]
])('the next run of a task %s', (_, credits) => {
	beforeEach(() => void (state.credits = credits));

	it('is some time after its hour for a browser import', async () => {
		expect(await nextRun('browser')).toEqual(new Date('2026-01-16T09:22:30Z'));
	});

	it('is on its hour for a feed', async () => {
		expect(await nextRun('feed')).toEqual(new Date('2026-01-16T09:00:00Z'));
	});
});
