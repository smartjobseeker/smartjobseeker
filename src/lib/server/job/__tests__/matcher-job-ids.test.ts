/**
 * Tests for filterEligibleJobs' job-id filter, which only `npm run match:jobs
 * -- -j <ids>` uses.
 *
 * It was `ANY(${jobIds})`, and drizzle renders an array inside `sql` as a
 * parenthesised list of parameters, so Postgres received `ANY(($1))` and
 * refused every call. Nothing else passes ids, so nothing noticed. A mocked
 * `sql` cannot show that, which is why these keep the real db module and
 * render the query with the real dialect; only the call that would reach
 * Postgres is replaced.
 */
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.fn(async (_query: SQL) => []);

vi.mock('#lib/server/db/index.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/db/index.ts')>()),
	queryRawDirect: (query: SQL) => sent(query)
}));
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({
	createJobMatchingAiChat: vi.fn()
}));

import { filterEligibleJobs, type JobMatchConfig } from '../matcher.js';

// The eligibility filter refuses a config without these two, and no skills.
const CONFIG: JobMatchConfig = {
	id: 1,
	profile_id: 1,
	job_types: ['fulltime'],
	experience_levels: null,
	work_location: ['remote'],
	locations: null,
	places: null
};
const SKILLS = ['python'];

const rendered = () => new PgDialect().sqlToQuery(sent.mock.calls[0][0]);

beforeEach(() => {
	sent.mockClear();
});

describe('filterEligibleJobs', () => {
	it('sends the job ids as one integer array', async () => {
		await filterEligibleJobs(3, CONFIG, SKILLS, [5, 7]);

		const { sql, params } = rendered();
		expect(sql).toMatch(/j\.id = ANY\(ARRAY\[\$1, ?\$2\]::int\[\]\)/);
		expect(params.slice(0, 2)).toEqual([5, 7]);
	});

	it('leaves the id filter out when no ids are given', async () => {
		await filterEligibleJobs(3, CONFIG, SKILLS);

		expect(rendered().sql).not.toContain('j.id = ANY');
	});

	it('offers only the jobs the profile imported', async () => {
		await filterEligibleJobs(3, CONFIG, SKILLS, [5, 7]);

		const { sql, params } = rendered();
		expect(sql).toMatch(/job_importers ji WHERE ji\.job_id = j\.id AND ji\.profile_id = \$3/);
		expect(params[2]).toBe(3);
	});
});
