/**
 * An application that could not be written whole is not written at all, against
 * a real database: a request put back after an error is approved again, and
 * what the first try left would then be there twice.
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

const enqueued = vi.hoisted(() => ({ jobs: [] as number[] }));
vi.mock('#lib/server/job/match-trigger.ts', () => ({
	triggerMatchForImport: async (_profileId: number, jobId: number) => {
		enqueued.jobs.push(jobId);
	}
}));

const SCRATCH = 'sjs_test_create_application';
const ALEX = 301;

let admin: pg.Client;
let client: pg.Client;
let app: typeof import('#lib/server/db/index.ts');
let createApplication: typeof import('../create').createApplication;

async function counts() {
	const { rows } = await client.query(
		`SELECT (SELECT count(*)::int FROM jobs) AS jobs,
		        (SELECT count(*)::int FROM job_importers) AS holders,
		        (SELECT count(*)::int FROM applications) AS applications,
		        (SELECT count(*)::int FROM application_status_log) AS log`
	);
	return rows[0];
}

/** Make every insert into `table` fail, until `mend`. */
async function breakInserts(table: string) {
	await client.query(
		`CREATE OR REPLACE FUNCTION broken() RETURNS trigger LANGUAGE plpgsql
		 AS $$ BEGIN RAISE EXCEPTION 'broken for the test'; END $$`
	);
	await client.query(
		`CREATE TRIGGER broken BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION broken()`
	);
}
async function mend(table: string) {
	await client.query(`DROP TRIGGER broken ON ${table}`);
}

describeDb('an application whose write breaks off', () => {
	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Backend Developer')`,
			[ALEX]
		);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		({ createApplication } = await import('../create'));
	}, 120_000);

	beforeEach(async () => {
		enqueued.jobs = [];
		await client.query('DELETE FROM applications');
		await client.query('DELETE FROM jobs');
	});

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		if (admin) {
			await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
			await admin.end();
		}
	});

	const add = () =>
		createApplication({
			profileId: ALEX,
			job: { title: 'Backend Developer', company: 'Acme Corp' }
		});

	it.each(['job_importers', 'applications', 'application_status_log'])(
		'leaves nothing behind when %s refuses its row, and is there once after a second try',
		async (table) => {
			await breakInserts(table);
			try {
				await expect(add()).rejects.toThrow();
			} finally {
				await mend(table);
			}
			expect(await counts()).toEqual({ jobs: 0, holders: 0, applications: 0, log: 0 });
			expect(enqueued.jobs).toEqual([]);

			const { jobId } = await add();
			expect(await counts()).toEqual({ jobs: 1, holders: 1, applications: 1, log: 1 });
			expect(enqueued.jobs).toEqual([jobId]);
		}
	);
});
