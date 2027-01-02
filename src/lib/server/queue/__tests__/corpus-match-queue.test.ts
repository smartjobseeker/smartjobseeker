/**
 * Who goes first in the queue that finds jobs for profiles, and how the page
 * that waits for a first batch hears how far it is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ add: vi.fn(), addBulk: vi.fn(), getJob: vi.fn(), on: vi.fn() }));

vi.mock('bullmq', () => ({
	Queue: class {
		add = mocks.add;
		addBulk = mocks.addBulk;
		getJob = mocks.getJob;
		on = mocks.on;
	}
}));

import {
	enqueueCorpusMatches,
	enqueueCorpusRerun,
	enqueueFirstPicks,
	firstPicksProgress
} from '../corpus-match-queue';

beforeEach(() => vi.clearAllMocks());

it('puts a first batch before a re-run, and a re-run before a night', async () => {
	await enqueueFirstPicks(7);
	await enqueueCorpusRerun(7, '2027-01-02');
	await enqueueCorpusMatches([{ profileId: 7, night: '2027-01-02' }]);

	// BullMQ takes the jobs without a priority first, and then the lowest number.
	const [first, rerun] = mocks.add.mock.calls.map(([, , opts]) => opts.priority);
	const [[[night]]] = mocks.addBulk.mock.calls;
	expect(first).toBeUndefined();
	expect(rerun).toBeGreaterThan(0);
	expect(night.opts.priority).toBeGreaterThan(rerun);
});

describe('a first batch', () => {
	it('is one job per profile, whose id is free again once it ends', async () => {
		await enqueueFirstPicks(7, new Date('2027-01-02T23:30:00Z'));
		expect(mocks.add).toHaveBeenCalledExactlyOnceWith(
			'first',
			{ profileId: 7, night: '2027-01-02', first: true },
			{ jobId: 'corpus-7-first', removeOnComplete: true, removeOnFail: true }
		);
	});

	it('is there without numbers until its openings have been ranked, and gone once it ends', async () => {
		mocks.getJob.mockResolvedValueOnce({ progress: 0 });
		expect(await firstPicksProgress(7)).toEqual({});

		mocks.getJob.mockResolvedValueOnce({ progress: { openings: 25_000, of: 50 } });
		expect(await firstPicksProgress(7)).toEqual({ openings: 25_000, of: 50 });

		mocks.getJob.mockResolvedValueOnce(undefined);
		expect(await firstPicksProgress(7)).toBeNull();
		expect(mocks.getJob).toHaveBeenLastCalledWith('corpus-7-first');
	});
});
