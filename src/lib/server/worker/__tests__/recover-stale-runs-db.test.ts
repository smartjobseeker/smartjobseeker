/**
 * What a worker that was killed leaves of a run, against a real database: one that
 * goes on keeps what it brought in and loses the rest of its list, because the next
 * attempt numbers its items from 1 again.
 *
 * Skipped without a Postgres server to make a scratch database on (see
 * `test-utils/scratch-db.ts`).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const state = vi.hoisted(() => ({ job: 'active' }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => {
	const queue = {
		getJob: async () =>
			state.job === 'missing' ? null : { getState: async () => state.job, remove: async () => {} }
	};
	return { getDesktopQueue: () => queue, getFeedQueue: () => queue };
});

const SCRATCH = 'sjs_test_recover_stale_runs';

describeDb('the runs a killed worker left', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let recoverStaleRuns: typeof import('../run-recovery').recoverStaleRuns;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'Developer');
			INSERT INTO search_tasks (id, profile_id) VALUES (7, 101);
			INSERT INTO search_task_runs (id, search_task_id, status, triggered_by, bullmq_job_id)
			VALUES (40, 7, 'running', 'user', 'job-40');
		`);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		({ recoverStaleRuns } = await import('../run-recovery'));
	}, 120_000);

	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		await client.query(`
			UPDATE search_task_runs SET status = 'running';
			DELETE FROM search_task_run_items;
			INSERT INTO search_task_run_items (run_id, position, status, created_at) VALUES
				(40, 1, 'completed', now()), (40, 2, 'processing', now()), (40, 3, 'pending', now());
		`);
	});

	afterAll(async () => {
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it.each([
		['active', 'queued', ['completed']],
		['missing', 'cancelled', ['completed', 'cancelled', 'cancelled']]
	])('whose job is %s are %s', async (job, status, items) => {
		state.job = job;
		await recoverStaleRuns();
		const run = await client.query('SELECT status FROM search_task_runs WHERE id = 40');
		expect(run.rows[0].status).toBe(status);
		const left = await client.query('SELECT status FROM search_task_run_items ORDER BY position');
		expect(left.rows.map((row) => row.status)).toEqual(items);
	});
});
