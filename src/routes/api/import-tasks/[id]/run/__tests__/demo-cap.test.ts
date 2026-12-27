/**
 * The Run button on a demo account, held to its link's run limit.
 *
 * Worth pinning: the run is counted in the transaction that records it, and a
 * refused one leaves nothing behind, in the database or in the queue.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	take: vi.fn(),
	insert: vi.fn(),
	update: vi.fn(),
	addScrapeJob: vi.fn(),
	tx: {} as Record<string, unknown>
}));

vi.mock('#lib/server/db/index.ts', () => {
	const task = {
		id: 7,
		platform_id: 1,
		status: 'idle',
		search_url: 'https://jobs.example.com',
		profile: { user_id: 'user-1' },
		job_platform: { name: 'Example Board', status: 'published', fetch_mode: 'feed' }
	};
	mocks.tx.insert = mocks.insert;
	return {
		dbDirect: {
			query: { search_tasks: { findFirst: async () => task } },
			transaction: async (work: (tx: unknown) => Promise<unknown>) => work(mocks.tx),
			update: mocks.update
		}
	};
});
// The lock and what it finds: `import-tasks/task-lock-db.test.ts`.
vi.mock('#lib/server/import-tasks/task-lock.ts', () => ({
	lockTask: async () => null,
	unfinishedRuns: async () => []
}));
vi.mock('#lib/server/demo/run-cap.ts', () => ({ takeDemoRun: mocks.take }));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ available: 1000 }),
	outOfCreditsMessage: () => ''
}));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	getDeviceById: vi.fn(),
	getPreferredDevice: vi.fn()
}));
vi.mock('#lib/server/device-rate-budget.ts', () => ({ checkDeviceRateBudget: vi.fn() }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({
	addScrapeJob: mocks.addScrapeJob,
	getActiveJobForSearch: async () => null,
	getWaitingJobForSearch: async () => null,
	removeActiveJob: vi.fn(),
	removeWaitingJob: vi.fn()
}));

import { POST } from '../+server';

const run = (user: Record<string, unknown>) =>
	POST({
		params: { id: '7' },
		locals: { user: { id: 'user-1', ...user } }
	} as unknown as Parameters<typeof POST>[0]);

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	mocks.insert.mockReturnValue({ values: () => ({ returning: async () => [{ id: 40 }] }) });
	mocks.update.mockReturnValue({ set: () => ({ where: async () => {} }) });
	mocks.addScrapeJob.mockResolvedValue({ id: 'job' });
	mocks.take.mockResolvedValue({ taken: true });
});

describe('running a search on a demo account', () => {
	it('counts the run in the transaction that records it', async () => {
		const response = await run({ is_demo: true });
		expect(await response.json()).toMatchObject({ status: 'queued', runId: 40 });
		expect(mocks.take).toHaveBeenCalledExactlyOnceWith('user-1', mocks.tx);
	});

	it('is refused past the limit, with no run and nothing queued', async () => {
		mocks.take.mockResolvedValue({ taken: false, max: 3 });
		await expect(run({ is_demo: true })).rejects.toMatchObject({
			status: 429,
			body: { message: 'This demo is limited to 3 import runs.' }
		});
		expect(mocks.insert).not.toHaveBeenCalled();
		expect(mocks.update).not.toHaveBeenCalled();
		expect(mocks.addScrapeJob).not.toHaveBeenCalled();
	});

	it('counts nothing for an account that is no demo', async () => {
		await run({ is_demo: false });
		expect(mocks.take).not.toHaveBeenCalled();
		expect(mocks.addScrapeJob).toHaveBeenCalledOnce();
	});
});
