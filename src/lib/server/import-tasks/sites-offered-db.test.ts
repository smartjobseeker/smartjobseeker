/**
 * Which job sites an account is offered, against a real database: a scratch one
 * built from the migrations. An install without browser import offers only the
 * sites that have a feed, and keeps a site that a task already points at.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `task-lock-db.test.ts`. Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const install = vi.hoisted(() => ({ browserImport: true }));
vi.mock('#lib/server/config.ts', () => ({ config: install }));

const SCRATCH = 'sjs_test_sites_offered';
const MIGRATIONS = resolve(import.meta.dirname, '../../../../drizzle');
const PROFILE = 101;
const FEED = 900;
const BROWSER = 901;
const OWN_BROWSER = 902;
const USED_BROWSER = 903;

describeDb('sites offered', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let offered: (userId: string, profileId: number) => Promise<number[]>;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'owner', 'Backend Developer')`
		);
		// The migrations add sites of their own.
		await client.query('DELETE FROM job_platforms');
		await client.query(
			`INSERT INTO job_platforms (id, key, name, url, status, fetch_mode, created_by_user_id) VALUES
			 (${FEED}, 'feed', 'Feed Board', 'https://feed.example.com', 'published', 'feed', NULL),
			 (${BROWSER}, 'browser', 'Browser Board', 'https://browser.example.com', 'published', 'browser', NULL),
			 (${OWN_BROWSER}, 'own', 'Own Board', 'https://own.example.com', 'draft', 'browser', 'owner'),
			 (${USED_BROWSER}, 'used', 'Used Board', 'https://used.example.com', 'draft', 'browser', NULL)`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		const { sitesOffered } = await import('./sites-offered.ts');
		offered = async (userId, profileId) =>
			(await sitesOffered(userId, profileId)).map((site) => site.id);
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		install.browserImport = true;
		await client.query('DELETE FROM search_tasks');
	});

	it('offers the published sites and the ones the user added', async () => {
		expect(await offered('owner', PROFILE)).toEqual([FEED, BROWSER, OWN_BROWSER]);
	});

	it('offers only the sites with a feed on an install without browser import', async () => {
		install.browserImport = false;
		expect(await offered('owner', PROFILE)).toEqual([FEED]);
	});

	it('keeps a site that a task of the profile points at, on either install', async () => {
		await client.query(
			`INSERT INTO search_tasks (profile_id, platform_id, search_term) VALUES (${PROFILE}, ${USED_BROWSER}, 'backend')`
		);
		expect(await offered('owner', PROFILE)).toEqual([FEED, BROWSER, OWN_BROWSER, USED_BROWSER]);
		install.browserImport = false;
		expect(await offered('owner', PROFILE)).toEqual([FEED, USED_BROWSER]);
	});
});
