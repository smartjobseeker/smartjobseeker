/**
 * A hand-entered job is its holders' alone: the profiles that entered it or
 * applied to it. These pin how the ones nobody holds any more are deleted;
 * who may see a job is job-access.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const queries: string[] = [];
const mockRows = vi.fn();
const deleted: unknown[] = [];

vi.mock('#lib/server/db/index.ts', () => ({
	queryRawDirect: async (query: SQL) => {
		queries.push(new PgDialect().sqlToQuery(query).sql);
		return mockRows();
	},
	dbDirect: {
		delete: () => ({
			where: async (where: unknown) => {
				deleted.push(where);
				return { rowCount: 2 };
			}
		})
	}
}));

const { deleteUnheldManualJobs, soleManualJobIds } = await import('./manual-jobs');

beforeEach(() => {
	queries.length = 0;
	deleted.length = 0;
	mockRows.mockReset();
});

describe('deleting with a profile', () => {
	it('reads the jobs only this profile holds', async () => {
		mockRows.mockResolvedValue([{ id: 3 }, { id: '9' }]);
		expect(await soleManualJobIds(12)).toEqual([3, 9]);
		const query = queries[0].replace(/\s+/g, ' ');
		expect(query).toContain('j.created_manually');
		// Someone else entering it, or applying to it, keeps it.
		expect(query).toContain('i.profile_id <> $');
		expect(query).toContain('a.profile_id <> $');
	});

	it('deletes only what nobody holds once the profile is gone', async () => {
		// Of the three read before the delete, one has found another holder since.
		mockRows.mockResolvedValue([{ id: 3 }, { id: 9 }]);
		expect(await deleteUnheldManualJobs([3, 9, 11])).toBe(2);
		expect(deleted).toHaveLength(1);
	});

	it('does nothing for an empty list, without asking', async () => {
		expect(await deleteUnheldManualJobs([])).toBe(0);
		expect(queries).toHaveLength(0);
		mockRows.mockResolvedValue([]);
		expect(await deleteUnheldManualJobs([3])).toBe(0);
		expect(deleted).toHaveLength(0);
	});
});
