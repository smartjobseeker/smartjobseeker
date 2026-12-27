/**
 * One due task that cannot be handled, and the ones after it: they are other
 * people's, and start all the same. A profile's time zone is free text, which is
 * how one came to be.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	due: [] as Record<string, unknown>[],
	updates: [] as Record<string, unknown>[],
	queue: vi.fn()
}));

vi.mock('#lib/server/config.ts', () => ({ config: { browserImport: true } }));
vi.mock('#lib/server/db/index.ts', async () => ({
	...(await vi.importActual<object>('drizzle-orm')),
	dbDirect: {
		query: {
			search_tasks: { findMany: async () => state.due },
			users: { findFirst: async () => ({ is_demo: false, timezone: null }) }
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

import { type SchedulerOptions, startScheduler } from '../scheduler.ts';
import type { WorkerRuntime } from '../runtime.ts';

const task = (id: number, zones: object = {}, status = 'published') => ({
	id,
	platform_id: 1,
	search_url: 'https://jobs.example.com',
	schedule_interval_hours: 24,
	schedule_preferred_hour: 9,
	profile: {
		user_id: `user-${id}`,
		location_timezone: null,
		browser_timezone: null,
		...zones
	},
	job_platform: { name: 'Example Board', status, fetch_mode: 'browser' }
});

async function cycle(due: ReturnType<typeof task>[], options?: SchedulerOptions) {
	state.due = due;
	await startScheduler(
		{
			isRunning: () => true,
			periodicJobs: { start: (job: { run: () => Promise<void> }) => job.run() }
		} as unknown as WorkerRuntime,
		options
	);
}
const queued = () => state.queue.mock.calls.map(([asked]) => asked.id);

beforeEach(() => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	state.updates = [];
	state.queue.mockReset().mockResolvedValue({ queued: true, runId: 40, jobId: 'job' });
});

const TYPED = { location_timezone: 'UTC+1 / EST', browser_timezone: 'America/New_York' };

it('puts a task off by the next time zone that is one', async () => {
	vi.useFakeTimers({ now: new Date('2026-01-15T12:00:00Z') });
	vi.spyOn(Math, 'random').mockReturnValue(0);
	try {
		await cycle([task(1, TYPED, 'paused'), task(2)]);
	} finally {
		vi.useRealTimers();
	}
	// Nine in New York, today.
	expect((state.updates[0].next_scheduled_run as Date).toISOString()).toMatch(/^2026-01-15T14:/);
	expect(queued()).toEqual([2]);
});

it('queues a run for one with a time zone that is none', async () => {
	await cycle([task(1, TYPED), task(2, { location_timezone: 'home' })]);
	expect(queued()).toEqual([1, 2]);
});

it('goes on after a task that fails', async () => {
	await cycle([task(1), task(2)], {
		deviceGate: async (due) => {
			if (due.id === 1) throw new Error('something else');
			return { action: 'go', apiKeyId: 9 };
		}
	});
	expect(queued()).toEqual([2]);
});

it.each([{ unfinished: 'waiting' }, { refused: 'It was set to another device just now.' }])(
	'leaves a task due that cannot start for now: %j',
	async (answer) => {
		state.queue.mockResolvedValue({ queued: false, ...answer });
		await cycle([task(1)]);
		expect(state.updates).toEqual([]);
	}
);
