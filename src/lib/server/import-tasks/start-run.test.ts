/**
 * What stands between "run this import" and the queue. Each refusal leaves
 * nothing behind: no run, no change to the task, nothing queued.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	task: null as Record<string, unknown> | null,
	queueImportRun: vi.fn(),
	available: 1000,
	active: vi.fn(),
	waiting: vi.fn(),
	removeActive: vi.fn(),
	deviceById: vi.fn(),
	preferredDevice: vi.fn(),
	budget: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { search_tasks: { findFirst: async () => mocks.task } } }
}));
vi.mock('#lib/server/config.ts', () => ({ config: { browserProvider: 'tunnel' } }));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: mocks.available }),
	outOfCreditsMessage: () => 'out of credits'
}));
vi.mock('#lib/server/device-rate-budget.ts', () => ({ checkDeviceRateBudget: mocks.budget }));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	getDeviceById: mocks.deviceById,
	getPreferredDevice: mocks.preferredDevice
}));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	getActiveJobForSearch: mocks.active,
	getWaitingJobForSearch: mocks.waiting,
	removeActiveJob: mocks.removeActive
}));
vi.mock('./queue-run.ts', () => ({ queueImportRun: mocks.queueImportRun }));

import { startImportRun } from './start-run.ts';

const USER = { id: 'user-1' };

function task(over: Record<string, unknown> = {}, platform: Record<string, unknown> = {}) {
	mocks.task = {
		id: 7,
		platform_id: 1,
		status: 'idle',
		search_url: null,
		browser_provider: null,
		sjsbrowser_api_key: null,
		profile: { user_id: USER.id },
		job_platform: {
			name: 'Example Board',
			status: 'published',
			fetch_mode: 'browser',
			search_page_url: 'https://jobs.example.com/search',
			url: 'https://jobs.example.com',
			...platform
		},
		...over
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	task();
	mocks.active.mockResolvedValue(undefined);
	mocks.waiting.mockResolvedValue(undefined);
	mocks.available = 1000;
	mocks.preferredDevice.mockResolvedValue({ apiKeyId: 9, isShared: false });
	mocks.budget.mockResolvedValue({ allowed: true });
	mocks.queueImportRun.mockResolvedValue({ queued: true, runId: 40, jobId: 'job' });
});

it('queues the run on the preferred device, from the board’s search page', async () => {
	expect(await startImportRun(7, USER)).toEqual({
		ok: true,
		status: 'queued',
		runId: 40,
		jobId: 'job'
	});
	expect(mocks.queueImportRun).toHaveBeenCalledExactlyOnceWith(
		mocks.task,
		expect.objectContaining({
			triggeredBy: 'user',
			searchUrl: 'https://jobs.example.com/search',
			apiKeyId: 9,
			demoUserId: null
		})
	);
});

it('asks for no device and no budget for a feed', async () => {
	task({}, { fetch_mode: 'feed' });
	expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
	expect(mocks.preferredDevice).not.toHaveBeenCalled();
	expect(mocks.budget).not.toHaveBeenCalled();
});

describe('is refused', () => {
	it.each<[string, () => void, number]>([
		['a task that is not there', () => (mocks.task = null), 404],
		['somebody else’s task', () => task({ profile: { user_id: 'user-2' } }), 403],
		['a task without a site', () => task({ platform_id: null, job_platform: null }), 400],
		['a site we stopped reading', () => task({}, { status: 'paused' }), 400],
		['no device connected', () => mocks.preferredDevice.mockResolvedValue(null), 400],
		['a device past its budget', () => mocks.budget.mockResolvedValue({ allowed: false }), 429],
		[
			'a demo past its runs',
			() => mocks.queueImportRun.mockResolvedValue({ queued: false, demoMax: 3 }),
			429
		]
	])('%s', async (what, arrange, status) => {
		arrange();
		expect(await startImportRun(7, USER)).toMatchObject({ ok: false, status });
		if (!what.startsWith('a demo')) expect(mocks.queueImportRun).not.toHaveBeenCalled();
	});

	it('an account out of credits, before anything is queued', async () => {
		mocks.available = 14;
		expect(await startImportRun(7, USER)).toEqual({
			ok: false,
			status: 403,
			error: 'out of credits'
		});
		expect(mocks.queueImportRun).not.toHaveBeenCalled();
	});
});

describe('a device that ran an import moments ago', () => {
	const nextAt = new Date('2026-05-01T10:03:00Z');
	beforeEach(() => {
		mocks.budget.mockResolvedValue({
			allowed: false,
			reason: 'device_spacing',
			error: 'wait a few minutes',
			nextAt
		});
	});

	it('refuses a run on its own, and takes one of a set in its turn', async () => {
		expect(await startImportRun(7, USER)).toMatchObject({ ok: false, status: 429 });
		expect(mocks.queueImportRun).not.toHaveBeenCalled();

		expect(await startImportRun(7, USER, { mayWait: true })).toMatchObject({
			ok: true,
			status: 'queued',
			startAt: nextAt
		});
		expect(mocks.queueImportRun.mock.calls[0][1]).toMatchObject({ startAt: nextAt });
	});

	it('never waits out a daily limit', async () => {
		for (const reason of ['device_daily', 'sharee_daily']) {
			mocks.budget.mockResolvedValue({ allowed: false, reason, error: 'enough for today' });
			expect(await startImportRun(7, USER, { mayWait: true })).toMatchObject({
				ok: false,
				error: 'enough for today'
			});
		}
		expect(mocks.queueImportRun).not.toHaveBeenCalled();
	});
});

describe('a task that already has a job', () => {
	it('is left alone while it runs or waits', async () => {
		task({ status: 'running' });
		mocks.active.mockResolvedValue({});
		expect(await startImportRun(7, USER)).toEqual({ ok: true, status: 'already_running' });

		mocks.active.mockResolvedValue(undefined);
		mocks.waiting.mockResolvedValue({});
		expect(await startImportRun(7, USER)).toEqual({ ok: true, status: 'already_queued' });
		expect(mocks.queueImportRun).not.toHaveBeenCalled();
	});

	it('starts again when that job is a leftover', async () => {
		task({ status: 'error' });
		mocks.active.mockResolvedValue({});
		expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
		expect(mocks.removeActive).toHaveBeenCalledWith(7);
	});
});
