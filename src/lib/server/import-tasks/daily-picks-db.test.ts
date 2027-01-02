/**
 * The row of daily jobs among the imports, against a real database: what it
 * found last, what it still needs, and that it is absent where it is off.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_daily_picks';
const PROFILE = 101;

describeDb('dailyPicks', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let picks: () => ReturnType<typeof import('./daily-picks.ts').dailyPicks>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'owner', 'Developer');
			INSERT INTO jobs (id, title) SELECT n, 'Job ' || n FROM generate_series(1, 5) n;
			INSERT INTO job_importers (job_id, profile_id, source, date_created) VALUES
				(1, ${PROFILE}, 'corpus', '2027-01-01T03:00:00Z'),
				(2, ${PROFILE}, 'corpus', '2027-01-02T03:00:00Z'),
				(3, ${PROFILE}, 'corpus', '2027-01-02T03:10:00Z'),
				(4, ${PROFILE}, 'task', '2027-01-02T09:00:00Z');
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { dailyPicks } = await import('./daily-picks.ts');
		picks = () => dailyPicks(PROFILE);
	}, 120_000);

	beforeEach(() => vi.stubEnv('SJS_CORPUS_PICKS', 'on'));
	afterEach(() => vi.unstubAllEnvs());
	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('is absent on a server that finds none', async () => {
		vi.stubEnv('SJS_CORPUS_PICKS', '');
		expect(await picks()).toBeNull();
	});

	it('counts the last night only, and no import of their own', async () => {
		expect((await picks())?.last).toEqual({ at: new Date('2027-01-02T03:10:00Z'), jobs: 2 });
	});

	it('asks for preferences, then for skills', async () => {
		expect((await picks())?.needs).toBe('preferences');
		await client.query(
			`UPDATE match_config SET job_types = '["fulltime"]', work_location = '["remote"]'`
		);
		expect((await picks())?.needs).toBe('skills');
		await client.query(`
			INSERT INTO tech_skill_categories (id, name, profile_id) VALUES (1, 'Code', ${PROFILE});
			INSERT INTO tech_skills (name, category_id) VALUES ('React', 1);
		`);
		expect((await picks())?.needs).toBeNull();
	});
});
