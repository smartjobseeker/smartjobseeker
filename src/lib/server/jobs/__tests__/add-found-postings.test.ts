/**
 * addFoundPostings, what add_jobs writes with: the fields structured data
 * stated win over the parse, a posting the profile already holds is skipped,
 * and the jobs it adds share one batch id.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	parsePastedPosting: vi.fn(),
	insertManualJob: vi.fn(),
	findHeldDuplicate: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/jobs/add-manual-job.ts', () => ({
	parsePastedPosting: mocks.parsePastedPosting,
	insertManualJob: mocks.insertManualJob
}));
vi.mock('#lib/server/jobs/held-duplicate.ts', () => ({
	findHeldDuplicate: mocks.findHeldDuplicate
}));
vi.mock('#lib/server/jobs/manual-jobs.ts', () => ({ deleteUnheldManualJobs: vi.fn() }));
vi.mock('#lib/server/jobs/split-postings.ts', () => ({ MAX_POSTINGS: 50 }));

const { addFoundPostings } = await import('../add-job-batch');

let nextId = 100;

beforeEach(() => {
	vi.clearAllMocks();
	nextId = 100;
	mocks.insertManualJob.mockImplementation(async () => ++nextId);
	mocks.findHeldDuplicate.mockResolvedValue(null);
	mocks.parsePastedPosting.mockImplementation(async (text: string) =>
		text === 'unreadable' ? null : { title: `Parsed ${text}`, company: 'Parsed Co' }
	);
});

describe('addFoundPostings', () => {
	it('keeps the stated fields over the parse, and adds everything under one batch', async () => {
		const result = await addFoundPostings(12, [
			{ text: 'a', title: 'A', given: { title: 'Data Engineer', source_url: 'https://x.test/1' } },
			{ text: 'b', title: null }
		]);

		expect(mocks.parsePastedPosting).toHaveBeenCalledWith('a', {
			profileId: 12,
			sourceUrl: 'https://x.test/1'
		});
		const [first, second] = mocks.insertManualJob.mock.calls;
		expect(first[1]).toEqual({
			title: 'Data Engineer',
			source_url: 'https://x.test/1',
			job_description: 'a'
		});
		// Not reviewed: what was sent wins, the parse fills the rest.
		expect(first[3]).toBe(false);
		expect(first[5]).toBe(second[5]);
		expect(first[5]).toBe(result.batchId);
		expect(result.added).toEqual([
			{ id: 101, title: 'Data Engineer', company: 'Parsed Co' },
			{ id: 102, title: 'Parsed b', company: 'Parsed Co' }
		]);
	});

	it('skips a posting the profile already holds, and counts the unread', async () => {
		mocks.findHeldDuplicate.mockImplementation(async (_profile, job) =>
			job.title === 'Parsed b' ? { id: 77, title: 'Parsed b', company: 'Parsed Co' } : null
		);
		const result = await addFoundPostings(12, [
			{ text: 'unreadable', title: null, given: { title: 'Kept as given' } },
			{ text: 'b', title: null }
		]);

		expect(result.added).toEqual([{ id: 101, title: 'Kept as given', company: null }]);
		expect(result.held).toEqual([
			{
				title: 'Parsed b',
				company: 'Parsed Co',
				job: { id: 77, title: 'Parsed b', company: 'Parsed Co' }
			}
		]);
		expect(result.unread).toBe(1);
	});

	it('leaves out a posting with neither a title nor a company', async () => {
		mocks.parsePastedPosting.mockResolvedValue({ title: null, company: null });
		const result = await addFoundPostings(12, [{ text: 'Lunch on Friday?', title: null }]);
		expect(result).toMatchObject({ batchId: null, added: [], untitled: 1 });
		expect(mocks.insertManualJob).not.toHaveBeenCalled();
	});

	it('makes no batch when every posting is already held', async () => {
		mocks.findHeldDuplicate.mockResolvedValue({ id: 77, title: 'x', company: 'y' });
		const result = await addFoundPostings(12, [{ text: 'a', title: null }]);
		expect(result.batchId).toBeNull();
		expect(mocks.insertManualJob).not.toHaveBeenCalled();
	});

	it('refuses more than one upload may add', async () => {
		const many = Array.from({ length: 51 }, () => ({ text: 'a', title: null }));
		await expect(addFoundPostings(12, many)).rejects.toThrow(/At most 50/);
	});
});
