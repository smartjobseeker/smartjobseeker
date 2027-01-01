/** The model calls of a feed import read postings, so they count as background work (SEC-091). */
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	process: undefined as undefined | ((job: unknown) => Promise<unknown>),
	unpaid: false,
	owner: 'user-1',
	runFeedImport: vi.fn()
}));

vi.mock('bullmq', () => ({
	Job: class {},
	DelayedError: class DelayedError extends Error {},
	Worker: class {
		constructor(_name: string, process: (job: unknown) => Promise<unknown>) {
			mocks.process = process;
		}
		on() {}
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		select: () => ({
			from: () => ({ innerJoin: () => ({ where: async () => [{ userId: mocks.owner }] }) })
		})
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

it('runs one import of an account at a time, and lets another account through', async () => {
	mocks.unpaid = false;
	mocks.runFeedImport.mockReset();
	let finish = () => {};
	mocks.runFeedImport.mockImplementationOnce(
		() => new Promise((resolve) => (finish = () => resolve({ jobsProcessed: 1 })))
	);
	mocks.runFeedImport.mockResolvedValue({ jobsProcessed: 3 });
	createFeedWorker({ connection: {} } as Parameters<typeof createFeedWorker>[0]);
	const moveToDelayed = vi.fn();
	const run = (id: string) =>
		mocks.process!({ id, data: { runId: 41, searchTaskId: 7 }, moveToDelayed });

	const first = run('a');
	await vi.waitFor(() => expect(mocks.runFeedImport).toHaveBeenCalledOnce());
	await expect(run('b')).rejects.toThrow();
	expect(moveToDelayed).toHaveBeenCalledOnce();

	mocks.owner = 'user-2';
	await expect(run('c')).resolves.toEqual({ jobsProcessed: 3 });

	mocks.owner = 'user-1';
	finish();
	await first;
	await expect(run('b')).resolves.toEqual({ jobsProcessed: 3 });
});
