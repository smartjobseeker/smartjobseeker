/**
 * A demo link's run limit, against a real database: a scratch one built from
 * the migrations. Two runs started at once must not both be the last one, a run
 * that is not recorded must not be counted, and deleting a search must not give
 * its runs back. None of that shows without a database.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `texts/__tests__/live-text-db.test.ts`:
 *
 *   SJS_POSTGRES_URL_HOST=postgres://postgres:postgres@localhost:5432/smartjobseeker \
 *     npx vitest run src/lib/server/demo/__tests__/run-cap-db.test.ts
 *
 * Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_demo_run_cap';
const baseUrl = process.env.SJS_POSTGRES_URL_HOST;
const urlFor = (database: string) => {
	const u = new URL(baseUrl!);
	u.pathname = `/${database}`;
	return u.toString();
};

async function reachable(url: string) {
	const probe = new pg.Client({ connectionString: url });
	try {
		await probe.connect();
	} catch {
		return false;
	}
	await probe.end();
	return true;
}
const describeDb = baseUrl && (await reachable(urlFor('postgres'))) ? describe : describe.skip;

describeDb('takeDemoRun', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let db: typeof import('#lib/server/db/index.ts').dbDirect;
	let takeDemoRun: typeof import('../run-cap').takeDemoRun;

	beforeAll(async () => {
		admin = new pg.Client({ connectionString: urlFor('postgres') });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin.query(`CREATE DATABASE ${SCRATCH}`);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_demo) VALUES
				('host', 'host@example.com', false), ('demo', 'demo@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (101, 'demo', 'Backend Developer')`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		db = (await import('#lib/server/db/index.ts')).dbDirect;
		takeDemoRun = (await import('../run-cap')).takeDemoRun;
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM demo_links');
	});

	const link = (maxRuns: number | null) =>
		client.query(
			`INSERT INTO demo_links (token, created_by, ttl_seconds, expires_at, max_runs, demo_user_id)
			 VALUES ('token', 'host', 3600, now() + interval '1 hour', $1, 'demo')`,
			[maxRuns]
		);
	const used = async () =>
		(await client.query('SELECT runs_used FROM demo_links')).rows[0].runs_used as number;
	const take = () => db.transaction((tx) => takeDemoRun('demo', tx));

	it('counts runs up to the limit and refuses the next', async () => {
		await link(2);
		expect(await take()).toEqual({ taken: true });
		expect(await take()).toEqual({ taken: true });
		expect(await take()).toEqual({ taken: false, max: 2 });
		expect(await used()).toBe(2);
	});

	it('gives the last run to one of several started at once', async () => {
		await link(3);
		const results = await Promise.all(Array.from({ length: 6 }, take));
		expect(results.filter((r) => r.taken)).toHaveLength(3);
		expect(await used()).toBe(3);
	});

	it('does not count a run that was not recorded', async () => {
		await link(1);
		await expect(
			db.transaction(async (tx) => {
				await takeDemoRun('demo', tx);
				throw new Error('the run could not be written');
			})
		).rejects.toThrow('could not be written');
		expect(await used()).toBe(0);
	});

	it('keeps the count when the search and its runs are deleted', async () => {
		await link(1);
		await take();
		const { rows } = await client.query(
			`INSERT INTO search_tasks (profile_id) VALUES (101) RETURNING id`
		);
		await client.query(
			`INSERT INTO search_task_runs (search_task_id, status, triggered_by) VALUES ($1, 'completed', 'user')`,
			[rows[0].id]
		);
		await client.query('DELETE FROM search_tasks');
		expect((await client.query('SELECT 1 FROM search_task_runs')).rowCount).toBe(0);
		expect(await take()).toEqual({ taken: false, max: 1 });
	});

	it('lets a demo without a limit, or without a link, run', async () => {
		await link(null);
		expect(await take()).toEqual({ taken: true });
		expect(await used()).toBe(1);
		await client.query('DELETE FROM demo_links');
		expect(await take()).toEqual({ taken: true });
	});
});
