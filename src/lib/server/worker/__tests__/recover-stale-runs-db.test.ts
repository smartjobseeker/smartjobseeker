/**
 * What becomes of an import whose worker was killed outright, against a real
 * database built from the migrations.
 *
 * Needs SJS_POSTGRES_URL_HOST; skipped without one, like
 * `import-tasks/task-lock-db.test.ts`.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';
import { INTERRUPTED_TOO_OFTEN } from '../restart-recovery.ts';

// oss's test setup mocks these two for every test.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
const queue = vi.hoisted(() => ({ jobState: 'active' }));
vi.mock('#lib/server/queue/scraper-queue.ts', () => {
	const get = () => ({
		getJob: async () => ({ getState: async () => queue.jobState, remove: async () => {} })
	});
	return { getDesktopQueue: get, getFeedQueue: get };
});

const SCRATCH = 'sjs_test_recover_stale_runs';
const RUN = 40;

describeDb('an import whose worker was killed', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let mod: typeof import('../run-recovery.ts');

	const run = async () =>
		(
			await client.query(
				`SELECT status, error_message, failure_kind FROM search_task_runs WHERE id = ${RUN}`
			)
		).rows[0];
	const items = async () =>
		(
			await client.query(
				`SELECT status FROM search_task_run_items WHERE run_id = ${RUN} ORDER BY position`
			)
		).rows.map((r) => r.status);
	const jobFailed = (message: string) =>
		mod.handleRunJobFailed({ data: { runId: RUN } } as never, new Error(message), () => ({
			failure_kind: 'unknown'
		}));

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'Developer');
			INSERT INTO search_tasks (id, profile_id) VALUES (7, 101);
			INSERT INTO search_task_runs (id, search_task_id, status, triggered_by, bullmq_job_id)
				VALUES (${RUN}, 7, 'running', 'user', 'scrape-7-${RUN}');
		`);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		mod = await import('../run-recovery.ts');
	}, 120_000);

	afterAll(async () => {
		const { dbDirect } = await import('#lib/server/db/index.ts');
		await dbDirect.$client.end();
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		queue.jobState = 'active';
		await client.query(`
			UPDATE search_task_runs SET status = 'running', error_message = NULL, failure_kind = NULL;
			UPDATE search_tasks SET status = 'running';
			DELETE FROM search_task_run_items;
			INSERT INTO search_task_run_items (run_id, position, status, created_at) VALUES
				(${RUN}, 1, 'completed', now()), (${RUN}, 2, 'processing', now()), (${RUN}, 3, 'pending', now());
		`);
	});

	it('resumes without the items it had not finished, which it lists again', async () => {
		await mod.recoverStaleRuns();
		expect((await run()).status).toBe('queued');
		expect(await items()).toEqual(['completed']);
	});

	it('keeps those as cancelled when nothing will run it again', async () => {
		queue.jobState = 'failed';
		await mod.recoverStaleRuns();
		expect((await run()).status).toBe('cancelled');
		expect(await items()).toEqual(['completed', 'cancelled', 'cancelled']);
	});

	it('ends as ours, not the task’s, when it was killed too often', async () => {
		await jobFailed('job stalled more than allowable limit');
		expect(await run()).toEqual({
			status: 'error',
			error_message: INTERRUPTED_TOO_OFTEN,
			failure_kind: 'infrastructure'
		});
		expect(await items()).toEqual(['completed', 'cancelled', 'cancelled']);
	});

	it('leaves any other failure to the run’s own kinds', async () => {
		await jobFailed('no such page');
		expect(await run()).toMatchObject({ error_message: 'no such page', failure_kind: 'unknown' });
	});
});
