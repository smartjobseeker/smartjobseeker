/**
 * A site an account added, once an admin publishes it: everyone's imports sign in
 * and search where its row says, so whoever added it no longer fills that in.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_published_site';
const SITE = 900;
const LOGIN = 'https://sign-in.example.net/';
const SEARCH = 'https://jobs.example.com/search';

describeDb('a site somebody added', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let updatePlatformWithAudit: typeof import('./admin.ts').updatePlatformWithAudit;
	let resolveSite: typeof import('#lib/server/import-tasks/site.ts').resolveSite;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES
			 ('maker', 'maker@example.com', true), ('admin', 'admin@example.com', true)`
		);
		await client.query(`INSERT INTO profiles (id, user_id, title) VALUES (101, 'maker', 'Me')`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		updatePlatformWithAudit = (await import('./admin.ts')).updatePlatformWithAudit;
		resolveSite = (await import('#lib/server/import-tasks/site.ts')).resolveSite;
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM job_platforms');
		await client.query(
			`INSERT INTO job_platforms (id, key, name, url, status, created_by_user_id)
			 VALUES (${SITE}, 'example', 'Example', 'https://jobs.example.com', 'draft', 'maker')`
		);
	});

	const row = async () =>
		(await client.query(`SELECT * FROM job_platforms WHERE id = ${SITE}`)).rows[0];

	/** Its maker sets up a task on it, picked from the list or by its address. */
	const setUp = (isNew: boolean) =>
		resolveSite(
			{
				platformId: isNew ? null : SITE,
				isNew,
				url: isNew ? 'https://jobs.example.com' : null,
				name: null,
				loginPageUrl: LOGIN
			},
			{ userId: 'maker', profileId: 101, isAdmin: false },
			SEARCH
		);

	it('has no owner any more once it is published', async () => {
		await updatePlatformWithAudit(SITE, 'admin', { name: 'Example Jobs' });
		expect(await row()).toMatchObject({ name: 'Example Jobs', created_by_user_id: 'maker' });

		await updatePlatformWithAudit(SITE, 'admin', { status: 'published' });
		expect(await row()).toMatchObject({ status: 'published', created_by_user_id: null });
	});

	it('loses the owner at the next save when it was published with one', async () => {
		await client.query(`UPDATE job_platforms SET status = 'published'`);
		await updatePlatformWithAudit(SITE, 'admin', { status: 'published', name: 'Example' });
		expect((await row()).created_by_user_id).toBeNull();
	});

	it.each([
		['picked from the list', false],
		['added by its address', true]
	])('%s, takes its maker’s pages as a draft and not once published', async (_how, isNew) => {
		await client.query(`UPDATE job_platforms SET status = 'published'`);
		expect(await setUp(isNew)).toMatchObject({ id: SITE, searchPageUrl: null });
		expect(await row()).toMatchObject({ login_page_url: null, search_page_url: null });

		await client.query(`UPDATE job_platforms SET status = 'draft'`);
		await setUp(isNew);
		expect((await row()).login_page_url).toBe(LOGIN);
	});
});
