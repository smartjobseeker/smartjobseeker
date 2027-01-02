/**
 * What the job list shows of the jobs someone marked, against a real database:
 * a scratch database built from the migrations, and the page's own query.
 *
 * - a hidden job is in no list but the one that asks for it,
 *   and each list says how many it left out;
 * - a marked job that was never scored is still found under its mark, or
 *   leaving it out of All would make it unreachable;
 * - the next jobs start where the list now stands, so marking a few and
 *   scrolling on skips none.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST (see hand-added-jobs-db.test.ts). Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';
import type { JobListFilters } from '../list-jobs.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_list_jobs';

const PROFILE = 401;
const SCORED = [1, 2, 3, 4, 5];
const UNSCORED = 6;

describeDb('the job list and the marks on its jobs', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let list: typeof import('../list-jobs.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Backend Developer')`,
			[PROFILE]
		);
		// Newest first is 1, 2, 3, …, and so is best match first.
		for (const id of [...SCORED, UNSCORED]) {
			await client.query(
				`INSERT INTO jobs (id, title, company, status, date_posted, date_created)
				 VALUES ($1::int, 'Job ' || $1::int, 'Acme Corp', 'hiring', now() - $1::int * interval '1 day', now())`,
				[id]
			);
			await client.query(`INSERT INTO job_importers (job_id, profile_id) VALUES ($1, $2)`, [
				id,
				PROFILE
			]);
		}
		for (const id of SCORED) {
			await client.query(
				`INSERT INTO job_matches (job_id, profile_id, score) VALUES ($1, $2, $3)`,
				[id, PROFILE, 100 - id * 10]
			);
		}
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		list = await import('../list-jobs.ts');
	}, 120_000);

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		if (admin) {
			await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
			await admin.end();
		}
	});

	beforeEach(async () => {
		await client.query('DELETE FROM job_statuses');
	});

	async function mark(status: 'saved' | 'rejected', ...ids: number[]) {
		for (const id of ids) {
			await client.query(
				`INSERT INTO job_statuses (job_id, profile_id, status) VALUES ($1, $2, $3)`,
				[id, PROFILE, status]
			);
		}
	}

	async function show(params: Partial<JobListFilters>, offset = 0, limit = 20) {
		const filters = { ...list.parseJobListFilters(new URL('http://x/jobs')), ...params };
		const r = await list.listJobs(PROFILE, filters, offset, limit);
		return { ids: r.jobs.map((j) => j.id), total: r.totalCount, hidden: r.markedHidden };
	}

	it('leaves marked jobs out of every list and says how many', async () => {
		await mark('rejected', 2, UNSCORED);
		expect(await show({})).toEqual({ ids: [1, 3, 4, 5], total: 4, hidden: 2 });
		expect(await show({ sort: 'top' })).toEqual({ ids: [1, 3, 4, 5], total: 4, hidden: 1 });
		expect(await show({ minScore: '70' })).toEqual({ ids: [1, 3], total: 2, hidden: 1 });
		expect(await show({ minScore: 'unmatched' })).toEqual({ ids: [], total: 0, hidden: 1 });
	});

	it('shows, for each list, exactly the jobs that list counted', async () => {
		await mark('rejected', 2, UNSCORED);
		const status = 'rejected';
		expect((await show({ status })).ids).toEqual([2, UNSCORED]);
		expect((await show({ status, sort: 'top' })).ids).toEqual([2]);
		expect((await show({ status, minScore: '70' })).ids).toEqual([2]);
		expect((await show({ status, minScore: 'unmatched' })).ids).toEqual([UNSCORED]);
		expect((await show({ status })).hidden).toBeNull();
	});

	it('counts only the marked jobs the filters would have shown', async () => {
		await mark('rejected', 2, 3);
		expect((await show({ search: 'Job 3' })).hidden).toBe(1);
	});

	it('keeps an unscored saved job under Saved', async () => {
		await mark('saved', 4, UNSCORED);
		expect((await show({ status: 'saved' })).ids).toEqual([4, UNSCORED]);
		expect((await show({})).ids).toContain(4);
	});

	it('gives an agent the saved jobs, and how many there are beyond its page', async () => {
		await mark('saved', 2, 4, UNSCORED);
		await mark('rejected', 1);
		const { listProfileJobs } = await import('#lib/server/jobs/profile-jobs.ts');
		const saved = await listProfileJobs(PROFILE, { savedOnly: true });
		expect(saved.jobs.map((job) => job.id).sort()).toEqual([2, 4, UNSCORED]);
		expect(saved.total).toBe(3);
		const page = await listProfileJobs(PROFILE, { savedOnly: true, limit: 1 });
		expect([page.jobs.length, page.total]).toEqual([1, 3]);
		expect((await listProfileJobs(PROFILE, { limit: 2 })).total).toBe(6);
	});

	it('skips no job when some were marked before scrolling on', async () => {
		expect((await show({}, 0, 3)).ids).toEqual([1, 2, 3]);
		await mark('rejected', 1, 3);
		// One of the three is still listed, so the next start after one.
		const next = await show({}, 1, 3);
		expect(next.ids).toEqual([4, 5, UNSCORED]);
		expect(next.hidden).toBeNull();
	});
});
