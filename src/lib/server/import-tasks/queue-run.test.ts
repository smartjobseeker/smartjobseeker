/** A run that waits its turn on a device: what is recorded, and what the queue is told. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	values: vi.fn(),
	addScrapeJob: vi.fn(),
	lock: vi.fn(),
	budget: vi.fn(),
	lockTask: vi.fn(),
	unfinished: vi.fn(),
	record: vi.fn(),
	tx: {}
}));

const STARTED = vi.hoisted(() => new Date('2026-12-27T10:00:00Z'));

vi.mock('#lib/server/db/index.ts', () => {
	const update = () => ({ set: () => ({ where: async () => {} }) });
	const insert = () => ({
		values: (row: unknown) => {
			mocks.values(row);
			return { returning: async () => [{ id: 40, started_at: STARTED }] };
		}
	});
	const joined = { innerJoin: () => ({ where: async () => [{ userId: 'user-1' }] }) };
	const select = () => ({ from: () => joined });
	return {
		dbDirect: {
			update,
			transaction: (run: (tx: unknown) => unknown) =>
				run(Object.assign(mocks.tx, { insert, select }))
		}
	};
});
vi.mock('#lib/server/device-rate-budget.ts', () => ({
	lockDeviceRuns: mocks.lock,
	checkDeviceRateBudget: mocks.budget,
	recordDeviceRun: mocks.record
}));
vi.mock('./task-lock.ts', () => ({
	lockTask: mocks.lockTask,
	unfinishedRuns: mocks.unfinished
}));
vi.mock('#lib/server/demo/run-cap.ts', () => ({ takeDemoRun: vi.fn() }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({ addScrapeJob: mocks.addScrapeJob }));

import { type QueueableTask, queueImportRun } from './queue-run.ts';

const TASK = {
	id: 7,
	platform_id: 1,
	sjsbrowser_api_key: 9,
	job_platform: { fetch_mode: 'browser' }
} as QueueableTask;
const RUN = {
	triggeredBy: 'user' as const,
	searchUrl: 'https://jobs.example.com',
	apiKeyId: 9,
	demoUserId: null,
	statusMessage: ''
};

const pace = { requesterId: 'user-1', isShared: true };
const nextAt = () => new Date(Date.now() + 180_000);

beforeEach(() => {
	vi.clearAllMocks();
	mocks.addScrapeJob.mockResolvedValue({ id: 'job' });
	mocks.budget.mockResolvedValue({ allowed: true });
	mocks.lockTask.mockImplementation(async (_tx, _id, condition) => condition(TASK));
	mocks.unfinished.mockResolvedValue([]);
});

it('counts the device’s runs behind its lock, in the transaction that records this one', async () => {
	expect(await queueImportRun(TASK, { ...RUN, pace })).toEqual({
		queued: true,
		runId: 40,
		jobId: 'job'
	});
	expect(mocks.lock).toHaveBeenCalledExactlyOnceWith(mocks.tx, 9);
	expect(mocks.budget).toHaveBeenCalledExactlyOnceWith({ apiKeyId: 9, ...pace }, mocks.tx);
	const order = [mocks.lock, mocks.lockTask, mocks.budget, mocks.values].map(
		(mock) => mock.mock.invocationCallOrder[0]
	);
	expect(order).toEqual([...order].sort((a, b) => a - b));
	expect(mocks.values.mock.calls[0][0]).not.toHaveProperty('started_at');
	expect(mocks.record).toHaveBeenCalledExactlyOnceWith(mocks.tx, {
		apiKeyId: 9,
		userId: 'user-1',
		runId: 40,
		startedAt: STARTED
	});
	expect(mocks.addScrapeJob.mock.calls[0][1]).toBeUndefined();
});

it('takes the device’s lock for staff too, and the task’s alone without a device', async () => {
	await queueImportRun(TASK, RUN);
	expect(mocks.lock).toHaveBeenCalledOnce();
	await queueImportRun(TASK, { ...RUN, apiKeyId: null });
	expect(mocks.lock).toHaveBeenCalledOnce();
	expect(mocks.lockTask).toHaveBeenCalledTimes(2);
	expect(mocks.budget).not.toHaveBeenCalled();
	expect(mocks.values).toHaveBeenCalledTimes(2);
	// Staff's run counts for whoever comes next; one without a device for nobody.
	expect(mocks.record).toHaveBeenCalledOnce();
});

it('records nothing for a device that ran an import moments ago', async () => {
	const budget = { allowed: false, reason: 'device_spacing', nextAt: nextAt() };
	mocks.budget.mockResolvedValue(budget);
	expect(await queueImportRun(TASK, { ...RUN, pace })).toEqual({ queued: false, budget });
	expect(mocks.values).not.toHaveBeenCalled();
	expect(mocks.addScrapeJob).not.toHaveBeenCalled();
});

it('takes the next turn when it may wait, and is held in the queue until then', async () => {
	const startAt = nextAt();
	mocks.budget.mockResolvedValue({ allowed: false, reason: 'device_spacing', nextAt: startAt });
	const queued = await queueImportRun(TASK, { ...RUN, pace: { ...pace, mayWait: true } });
	expect(queued).toMatchObject({ queued: true, startAt });
	expect(mocks.values.mock.calls[0][0]).toMatchObject({ started_at: startAt });
	const { delay } = mocks.addScrapeJob.mock.calls[0][1];
	expect(delay).toBeGreaterThan(170_000);
	expect(delay).toBeLessThanOrEqual(180_000);
});

it.each(['device_daily', 'sharee_daily'])('never waits out a daily limit: %s', async (reason) => {
	mocks.budget.mockResolvedValue({ allowed: false, reason });
	const refused = await queueImportRun(TASK, { ...RUN, pace: { ...pace, mayWait: true } });
	expect(refused).toMatchObject({ queued: false, budget: { reason } });
	expect(mocks.values).not.toHaveBeenCalled();
});

it.each([
	[['queued'], 'waiting'],
	[['queued', 'running'], 'running'],
	[['blocked'], 'running'],
	[['running', 'stopping'], 'stopping']
])('records no second run beside %j', async (statuses, unfinished) => {
	mocks.unfinished.mockResolvedValue(statuses);
	expect(await queueImportRun(TASK, { ...RUN, pace })).toEqual({ queued: false, unfinished });
	expect(mocks.values).not.toHaveBeenCalled();
	expect(mocks.addScrapeJob).not.toHaveBeenCalled();
});
