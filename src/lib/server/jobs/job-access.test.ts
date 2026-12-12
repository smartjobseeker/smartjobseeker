/**
 * Who may see a job: the profiles that hold it, and nobody else, wherever
 * the posting came from. These pin the conditions that rule turns into,
 * because a query that drops one shows a person what was imported for
 * another.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const queries: string[] = [];
const mockRows = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	queryRawDirect: async (query: SQL) => {
		queries.push(new PgDialect().sqlToQuery(query).sql.replace(/\s+/g, ' '));
		return mockRows();
	}
}));

const {
	accountMaySeeJob,
	foreignJobRowsSql,
	fromFeed,
	OWN_IMPORTS_ONLY,
	profileMaySeeJob,
	seeableJobByUrl,
	visibleJobsOnly
} = await import('./job-access');

const render = (query: SQL) => new PgDialect().sqlToQuery(query).sql.replace(/\s+/g, ' ');
const FEED = 'EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = j.id)';
/** Nothing in a condition about who may see a job asks where it came from. */
const noFeedPass = (query: string) => expect(query).not.toContain('ats_postings');

beforeEach(() => {
	queries.length = 0;
	mockRows.mockReset();
});

describe('a list of jobs', () => {
	it('shows what the profile imported or applied to, and nothing a feed brought in for others', () => {
		const condition = render(visibleJobsOnly(12));
		expect(condition).toContain(
			'job_importers held WHERE held.job_id = j.id AND held.profile_id = $1'
		);
		expect(condition).toContain(
			'applications applied WHERE applied.job_id = j.id AND applied.profile_id = $2'
		);
		noFeedPass(condition);
		// One condition, closed: nothing after it can widen it.
		expect(condition.startsWith('AND (')).toBe(true);
		expect(condition.trim().endsWith(')')).toBe(true);
	});
});

describe('what a profile is scored against', () => {
	it('is its own imports and nothing else', () => {
		expect(render(OWN_IMPORTS_ONLY)).toBe('AND ji.id IS NOT NULL');
	});
});

describe('opening a job', () => {
	it('asks whether one of the account’s profiles holds it, and nothing else', async () => {
		mockRows.mockResolvedValue([{ may: true }]);
		expect(await accountMaySeeJob(7, 'user-1')).toBe(true);
		noFeedPass(queries[0]);
		expect(queries[0]).toContain('job_importers');
		expect(queries[0]).toContain('applications');
		expect(queries[0]).toContain('p.user_id');
	});

	it('says no for anyone else, and when the answer does not come back', async () => {
		mockRows.mockResolvedValue([{ may: false }]);
		expect(await accountMaySeeJob(7, 'user-2')).toBe(false);
		mockRows.mockResolvedValue([]);
		expect(await accountMaySeeJob(7, 'user-2')).toBe(false);
		expect(await profileMaySeeJob(7, 12)).toBe(false);
	});

	it('asks the same of one profile with the condition the lists carry', async () => {
		mockRows.mockResolvedValue([{ may: true }]);
		expect(await profileMaySeeJob(7, 12)).toBe(true);
		expect(queries[0]).toContain('FROM jobs j WHERE j.id = $1 AND (');
		expect(queries[0]).toContain('held.profile_id = $2');
		noFeedPass(queries[0]);
	});
});

describe('finding a job by its address', () => {
	it('takes only a posting the account holds, and never a hand-entered job', async () => {
		mockRows.mockResolvedValue([{ id: '31' }]);
		expect(await seeableJobByUrl('https://example.com/job', 'user-1')).toBe(31);
		expect(queries[0]).toContain('j.source_url = $1');
		expect(queries[0]).toContain('NOT j.created_manually');
		noFeedPass(queries[0]);
		expect(queries[0]).toContain('job_importers');
		expect(queries[0]).toContain('p.user_id = $2');

		mockRows.mockResolvedValue([]);
		expect(await seeableJobByUrl('https://example.com/job', 'user-2')).toBeNull();
	});
});

describe('where a posting came from', () => {
	it('is asked of the corpus, for the demo copy alone', () => {
		expect(render(fromFeed())).toBe(FEED);
	});
});

describe('the cleanup', () => {
	it('finds the rows a profile has on a job it does not hold, a feed posting included', () => {
		for (const table of ['job_matches', 'job_statuses'] as const) {
			const query = render(foreignJobRowsSql(table));
			expect(query).toContain(`FROM "${table}" r`);
			noFeedPass(query);
			expect(query).toContain('i.profile_id = r.profile_id');
			expect(query).toContain('a.profile_id = r.profile_id');
		}
	});
});
