/** Which imported postings are queued for a score straight away. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	match: undefined as { id: number } | undefined,
	config: { id: 1 } as { id: number } | undefined,
	unscorable: [] as number[],
	enqueue: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			job_matches: { findFirst: async () => mocks.match },
			match_config: { findFirst: async () => mocks.config }
		}
	}
}));
vi.mock('#lib/server/queue/match-queue.ts', () => ({ enqueueMatchJob: mocks.enqueue }));
vi.mock('#lib/server/worker/unscorable-jobs.ts', () => ({
	unscorableJobIds: async () => mocks.unscorable
}));

import { triggerMatchForImport } from '../match-trigger';

beforeEach(() => {
	mocks.match = undefined;
	mocks.config = { id: 1 };
	mocks.unscorable = [];
	mocks.enqueue.mockReset();
});

it('queues a posting that has no score yet', async () => {
	await triggerMatchForImport(12, 5);
	expect(mocks.enqueue).toHaveBeenCalledExactlyOnceWith({
		profileId: 12,
		jobId: 5,
		triggeredBy: 'system'
	});
});

it('queues nothing for a posting with a score, or a profile without preferences', async () => {
	mocks.match = { id: 9 };
	await triggerMatchForImport(12, 5);
	mocks.match = undefined;
	mocks.config = undefined;
	await triggerMatchForImport(12, 5);
	expect(mocks.enqueue).not.toHaveBeenCalled();
});

// SEC-085: every import that met the posting again paid for one more try.
it('leaves alone a posting that had its paid tries today', async () => {
	mocks.unscorable = [5];
	await triggerMatchForImport(12, 5);
	expect(mocks.enqueue).not.toHaveBeenCalled();
	await triggerMatchForImport(12, 6);
	expect(mocks.enqueue).toHaveBeenCalledOnce();
});
