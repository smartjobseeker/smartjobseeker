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
	preferredDevice: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { search_tasks: { findFirst: async () => mocks.task } } }
}));
vi.mock('#lib/server/config.ts', () => ({ config: { browserProvider: 'tunnel' } }));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: mocks.available }),
	outOfCreditsMessage: () => 'out of credits'
}));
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

it('asks for no device for a feed, and holds it to none', async () => {
	task({}, { fetch_mode: 'feed' });
	expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
	expect(mocks.preferredDevice).not.toHaveBeenCalled();
	expect(mocks.queueImportRun.mock.calls[0][1]).not.toHaveProperty('pace');
});

it('runs its owner’s import on a device that runs no others', async () => {
	const own = { apiKeyId: 9, isShared: false, ownerOnly: true };
	mocks.preferredDevice.mockResolvedValue(own);
	expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
	task({ sjsbrowser_api_key: 9 });
	mocks.deviceById.mockResolvedValue(own);
	expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
});

describe('is refused', () => {
	it.each<[string, () => void, number]>([
		['a task that is not there', () => (mocks.task = null), 404],
		['somebody else’s task', () => task({ profile: { user_id: 'user-2' } }), 403],
		['a task without a site', () => task({ platform_id: null, job_platform: null }), 400],
		['a site we stopped reading', () => task({}, { status: 'paused' }), 400],
		['no device connected', () => mocks.preferredDevice.mockResolvedValue(null), 400],
		[
			'a shared device that runs only its owner’s imports',
			() => {
				task({ sjsbrowser_api_key: 9 });
				mocks.deviceById.mockResolvedValue({ apiKeyId: 9, isShared: true, ownerOnly: true });
			},
			400
		],
		[
			'at the queue: a device past its limits',
			() => mocks.queueImportRun.mockResolvedValue({ queued: false, budget: { allowed: false } }),
			429
		],
		[
			'at the queue: a demo past its runs',
			() => mocks.queueImportRun.mockResolvedValue({ queued: false, demoMax: 3 }),
			429
		]
	])('%s', async (what, arrange, status) => {
		arrange();
		expect(await startImportRun(7, USER)).toMatchObject({ ok: false, status });
		if (!what.startsWith('at the queue')) expect(mocks.queueImportRun).not.toHaveBeenCalled();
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

describe('on a device', () => {
	const pace = () => mocks.queueImportRun.mock.lastCall?.[1].pace;

	it('is held to its limits, for the person who asks', async () => {
		mocks.preferredDevice.mockResolvedValue({ apiKeyId: 9, isShared: true });
		await startImportRun(7, USER);
		expect(pace()).toEqual({ requesterId: USER.id, isShared: true, mayWait: undefined });

		await startImportRun(7, { ...USER, is_staff: true });
		expect(pace()).toBeUndefined();
	});

	it('of a set, says when its turn comes', async () => {
		const startAt = new Date('2026-05-01T10:03:00Z');
		mocks.queueImportRun.mockResolvedValue({ queued: true, runId: 40, jobId: 'job', startAt });
		expect(await startImportRun(7, USER, { mayWait: true })).toMatchObject({ ok: true, startAt });
		expect(pace()).toMatchObject({ mayWait: true });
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

	it('is left to its worker while it stops', async () => {
		task({ status: 'stopping' });
		mocks.active.mockResolvedValue({});
		expect(await startImportRun(7, USER)).toMatchObject({ ok: false, status: 409 });
		expect(mocks.removeActive).not.toHaveBeenCalled();
	});

	it('starts again when that job is a leftover', async () => {
		task({ status: 'error' });
		mocks.active.mockResolvedValue({});
		expect(await startImportRun(7, USER)).toMatchObject({ status: 'queued' });
		expect(mocks.removeActive).toHaveBeenCalledWith(7);
	});
});
