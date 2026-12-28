/**
 * Tests for Job Match Utilities (DB-dependent functions)
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFindFirst } = vi.hoisted(() => ({
	mockFindFirst: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			job_matches: { findFirst: mockFindFirst }
		}
	},
	eq: vi.fn((col: unknown, val: unknown) => [col, val]),
	and: vi.fn((...args: unknown[]) => args)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	job_matches: { profile_id: 'profile_id', job_id: 'job_id' }
}));

import { needsRematching } from '../matcher-utils.ts';

describe('needsRematching', () => {
	beforeEach(() => vi.clearAllMocks());

	it('returns true when no existing match', async () => {
		mockFindFirst.mockResolvedValueOnce(null);
		const result = await needsRematching(1, 100, { date_updated: new Date() });
		expect(result).toBe(true);
	});

	it('returns true when existing match has no timestamp', async () => {
		mockFindFirst.mockResolvedValueOnce({
			job_date_updated_when_matched: null
		});
		const result = await needsRematching(1, 100, { date_updated: new Date() });
		expect(result).toBe(true);
	});

	it('returns true when job has no date_updated', async () => {
		mockFindFirst.mockResolvedValueOnce({
			job_date_updated_when_matched: new Date('2025-01-01')
		});
		const result = await needsRematching(1, 100, { date_updated: null });
		expect(result).toBe(true);
	});

	it('returns true when job was updated after matching', async () => {
		mockFindFirst.mockResolvedValueOnce({
			job_date_updated_when_matched: new Date('2025-01-01')
		});
		const result = await needsRematching(1, 100, {
			date_updated: new Date('2025-06-01')
		});
		expect(result).toBe(true);
	});

	it("returns false when job hasn't been updated since matching", async () => {
		mockFindFirst.mockResolvedValueOnce({
			job_date_updated_when_matched: new Date('2025-06-01')
		});
		const result = await needsRematching(1, 100, {
			date_updated: new Date('2025-01-01')
		});
		expect(result).toBe(false);
	});

	it('returns false when timestamps are equal', async () => {
		const ts = new Date('2025-03-15');
		mockFindFirst.mockResolvedValueOnce({
			job_date_updated_when_matched: ts
		});
		const result = await needsRematching(1, 100, { date_updated: ts });
		expect(result).toBe(false);
	});

	it('queries with correct profile and job IDs', async () => {
		mockFindFirst.mockResolvedValueOnce(null);
		await needsRematching(42, 99, { date_updated: null });
		expect(mockFindFirst).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				where: [
					['profile_id', 42],
					['job_id', 99]
				]
			})
		);
	});
});
