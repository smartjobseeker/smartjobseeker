/** The model calls of a feed import read postings, so they count as background work (SEC-091). */
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	process: undefined as undefined | ((job: unknown) => Promise<unknown>),
	unpaid: false,
	runFeedImport: vi.fn()
}));

vi.mock('bullmq', () => ({
	Job: class {},
	Worker: class {
		constructor(_name: string, process: (job: unknown) => Promise<unknown>) {
			mocks.process = process;
		}
		on() {}
	}
}));
vi.mock('#lib/server/feed/feed-run.ts', () => ({ runFeedImport: mocks.runFeedImport }));
vi.mock('#lib/server/import-tasks/unpaid-run.ts', () => ({
	cancelUnpaidRun: async () => mocks.unpaid
}));

import { isBackgroundWork } from '#lib/server/llm/background-work.ts';
import { createFeedWorker } from '../feed-workers';

it('marks a feed import as background work', async () => {
	let marked = false;
	mocks.runFeedImport.mockImplementation(async () => {
		marked = isBackgroundWork();
		return { jobsProcessed: 2 };
	});
	createFeedWorker({ connection: {} } as Parameters<typeof createFeedWorker>[0]);
	const run = () => mocks.process!({ id: 'feed-1', data: { runId: 40, searchTaskId: 7 } });

	await expect(run()).resolves.toEqual({ jobsProcessed: 2 });
	expect(marked).toBe(true);

	mocks.unpaid = true;
	await expect(run()).resolves.toEqual({ jobsProcessed: 0 });
	expect(mocks.runFeedImport).toHaveBeenCalledOnce();
});
