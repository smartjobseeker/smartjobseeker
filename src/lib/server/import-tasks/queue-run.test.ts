/** A run that waits its turn on a device: what is recorded, and what the queue is told. */
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ values: vi.fn(), addScrapeJob: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => {
	const update = () => ({ set: () => ({ where: async () => {} }) });
	const insert = () => ({
		values: (row: unknown) => {
			mocks.values(row);
			return { returning: async () => [{ id: 40 }] };
		}
	});
	return {
		dbDirect: { update, transaction: (run: (tx: unknown) => unknown) => run({ insert, update }) }
	};
});
vi.mock('#lib/server/demo/run-cap.ts', () => ({ takeDemoRun: vi.fn() }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({ addScrapeJob: mocks.addScrapeJob }));

import { type QueueableTask, queueImportRun } from './queue-run.ts';

const TASK = {
	id: 7,
	platform_id: 1,
	job_platform: { fetch_mode: 'browser' }
} as QueueableTask;
const RUN = {
	triggeredBy: 'user' as const,
	searchUrl: 'https://jobs.example.com',
	apiKeyId: 9,
	demoUserId: null,
	statusMessage: ''
};

it('records the moment a run may start, and holds it in the queue until then', async () => {
	mocks.addScrapeJob.mockResolvedValue({ id: 'job' });

	await queueImportRun(TASK, RUN);
	expect(mocks.values.mock.calls[0][0]).not.toHaveProperty('started_at');
	expect(mocks.addScrapeJob.mock.calls[0][1]).toBeUndefined();

	const startAt = new Date(Date.now() + 180_000);
	await queueImportRun(TASK, { ...RUN, startAt });
	expect(mocks.values.mock.calls[1][0]).toMatchObject({ started_at: startAt });
	const { delay } = mocks.addScrapeJob.mock.calls[1][1];
	expect(delay).toBeGreaterThan(170_000);
	expect(delay).toBeLessThanOrEqual(180_000);
});
