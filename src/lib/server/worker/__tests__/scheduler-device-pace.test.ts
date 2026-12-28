/**
 * A scheduled run whose device was free when it was asked, and taken by the time
 * the run is recorded: it waits for the next cycle, or for its next slot.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	updates: [] as Record<string, unknown>[],
	queue: vi.fn(),
	config: { browserImport: true }
}));

vi.mock('#lib/server/config.ts', () => ({ config: state.config }));

vi.mock('#lib/server/db/index.ts', async () => ({
	...(await vi.importActual<object>('drizzle-orm')),
	dbDirect: {
		query: {
			search_tasks: {
				findMany: async () => [
					{
						id: 7,
						platform_id: 1,
						search_url: 'https://jobs.example.com',
						schedule_interval_hours: 24,
						schedule_preferred_hour: 9,
						profile: { user_id: 'user-1', location_timezone: null, browser_timezone: null },
						job_platform: { name: 'Example Board', status: 'published', fetch_mode: 'browser' }
					}
				]
			},
			users: { findFirst: async () => ({ is_demo: false, timezone: 'UTC' }) }
		},
		update: () => ({
			set: (values: Record<string, unknown>) => {
				state.updates.push(values);
				return { where: async () => {} };
			}
		})
	}
}));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: true }),
	describeSpendBlock: () => ''
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: 1000 })
}));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getActiveJobForSearch: async () => null,
	getWaitingJobForSearch: async () => null
}));
vi.mock('#lib/server/import-tasks/queue-run.ts', () => ({ queueImportRun: state.queue }));
vi.mock('../out-of-credits-notice.ts', () => ({ notifyOutOfCredits: vi.fn() }));

import { startScheduler } from '../scheduler.ts';
import type { WorkerRuntime } from '../runtime.ts';

const pace = { requesterId: 'user-1', isShared: false };

beforeEach(() => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	state.updates = [];
	state.queue.mockReset();
	state.config.browserImport = true;
});

it.each([
	['stays due while the device is between two runs', 'device_spacing', 0],
	['moves to its next slot at a daily limit', 'device_daily', 1]
])('%s', async (_what, reason, moved) => {
	state.queue.mockResolvedValue({ queued: false, budget: { allowed: false, reason } });
	const rt = {
		isRunning: () => true,
		periodicJobs: { start: (job: { run: () => unknown }) => job.run() }
	};
	await startScheduler(rt as unknown as WorkerRuntime, {
		deviceGate: async () => ({ action: 'go', apiKeyId: 9, pace })
	});
	expect(state.queue.mock.calls[0][1]).toMatchObject({ apiKeyId: 9, pace });
	expect(state.updates).toHaveLength(moved);
});

it('moves a browser import to its next slot on an install without browser import', async () => {
	state.config.browserImport = false;
	const rt = {
		isRunning: () => true,
		periodicJobs: { start: (job: { run: () => unknown }) => job.run() }
	};
	await startScheduler(rt as unknown as WorkerRuntime);
	expect(state.queue).not.toHaveBeenCalled();
	expect(state.updates).toHaveLength(1);
});
