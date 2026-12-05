/**
 * A hand-entered job is its holders' alone: the profiles that entered it or
 * applied to it. These pin the three questions that rule turns into.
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

const {
	deleteUnheldManualJobs,
	foreignManualJobMatchesSql,
	holdsManualJob,
	OWN_MANUAL_JOBS_ONLY,
	ownManualJobsOnly,
	soleManualJobIds
} = await import('./manual-jobs');

const render = (query: SQL) => new PgDialect().sqlToQuery(query).sql.replace(/\s+/g, ' ');

beforeEach(() => {
	queries.length = 0;
	deleted.length = 0;
	mockRows.mockReset();
});

describe('holdsManualJob', () => {
	it('says yes when one of the account’s profiles entered or applied to the job', async () => {
		mockRows.mockResolvedValue([{ held: true }]);
		expect(await holdsManualJob(7, 'user-1')).toBe(true);
		// Asked of the account's profiles, by importer and by application.
		expect(queries[0]).toContain('job_importers');
		expect(queries[0]).toContain('applications');
		expect(queries[0]).toContain('user_id');
	});

	it('says no for anyone else, and when the answer does not come back', async () => {
		mockRows.mockResolvedValue([{ held: false }]);
		expect(await holdsManualJob(7, 'user-2')).toBe(false);
		mockRows.mockResolvedValue([]);
		expect(await holdsManualJob(7, 'user-2')).toBe(false);
	});
});

describe('the condition on every query over the pool', () => {
	it('lets a hand-entered job through only where this profile holds it', () => {
		expect(render(OWN_MANUAL_JOBS_ONLY)).toBe('AND (NOT j.created_manually OR ji.id IS NOT NULL)');
		const standalone = render(ownManualJobsOnly(12));
		expect(standalone).toContain('NOT j.created_manually OR EXISTS');
		expect(standalone).toContain('held.profile_id = $1');
	});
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

describe('the cleanup', () => {
	it('finds matches a hand-entered job has for profiles that do not hold it', () => {
		const query = render(foreignManualJobMatchesSql());
		expect(query).toContain('j.created_manually');
		expect(query).toContain('i.profile_id = m.profile_id');
		expect(query).toContain('a.profile_id = m.profile_id');
	});
});
