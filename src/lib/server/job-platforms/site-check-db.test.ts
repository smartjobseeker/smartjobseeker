/**
 * An admin takes over what a site check found: the site's row changes, and each
 * change is in its history.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { SiteCheck } from '#lib/job-platforms/site-check.ts';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_site_check';
const SITE = 900;

const wall: SiteCheck = {
	page_url: 'https://board.example.com/login',
	access: 'sign_in',
	signed_in: null,
	sign_in_url: 'https://board.example.com/login',
	keywords: false,
	location: false,
	filters: {}
};
const open: SiteCheck = {
	...wall,
	page_url: 'https://board.example.com/jobs',
	access: 'open',
	sign_in_url: null,
	filters: {
		work_location: {
			values: { remote: 'found', hybrid: 'missing', onsite: 'unknown' },
			called: { remote: 'Remote' }
		}
	}
};

describeDb('taking over a site check', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let applySiteCheck: typeof import('./site-check.ts').applySiteCheck;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES
				('admin', 'admin@example.com', true), ('alex', 'alex@example.com', true),
				('sam', 'sam@example.com', true);
			 INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'A'), (102, 'sam', 'S')`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		applySiteCheck = (await import('./site-check.ts')).applySiteCheck;
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM job_platforms');
		await client.query(
			`INSERT INTO job_platforms (id, key, name, url, unsupported_filters)
			 VALUES (${SITE}, 'example', 'Example', 'https://board.example.com',
			         '{"work_location": ["remote"]}'),
			        (${SITE + 1}, 'other', 'Other', 'https://other.example.com', '{}')`
		);
	});

	const run = async (check: SiteCheck, status = 'success'): Promise<number> =>
		(
			await client.query(
				`INSERT INTO search_form_probe_runs (platform_id, target_url, kind, status, findings)
				 VALUES (${SITE}, 'https://board.example.com', 'site_check', $1, $2) RETURNING id`,
				[status, JSON.stringify({ site_check: check })]
			)
		).rows[0].id;
	const row = async () =>
		(await client.query(`SELECT * FROM job_platforms WHERE id = ${SITE}`)).rows[0];
	const history = async () =>
		(
			await client.query(
				`SELECT field, old_value, new_value FROM job_platform_changes ORDER BY field`
			)
		).rows;

	it('changes the filters it is sure of, and writes that down', async () => {
		const id = await run(open);
		expect(await applySiteCheck(SITE, id, 'admin', { asAdmin: true })).toMatchObject({ ok: true });
		expect((await row()).unsupported_filters).toEqual({ work_location: ['hybrid'] });
		expect(await history()).toEqual([
			{
				field: 'unsupported_filters.work_location',
				old_value: '["remote"]',
				new_value: '["hybrid"]'
			}
		]);
		const { rows } = await client.query(
			`SELECT applied_at FROM search_form_probe_runs WHERE id = ${id}`
		);
		expect(rows[0].applied_at).not.toBeNull();
	});

	it('changes nothing the second time', async () => {
		const id = await run(open);
		await applySiteCheck(SITE, id, 'admin', { asAdmin: true });
		expect(await applySiteCheck(SITE, id, 'admin', { asAdmin: true })).toEqual({
			ok: true,
			changes: []
		});
		expect(await history()).toHaveLength(1);
	});

	it('lets imports sign in first, on the page that came', async () => {
		await applySiteCheck(SITE, await run(wall), 'admin', { asAdmin: true });
		expect(await row()).toMatchObject({
			sign_in_first: true,
			login_page_url: 'https://board.example.com/login'
		});
		expect((await history()).map((h: { field: string }) => h.field)).toEqual([
			'login_page_url',
			'sign_in_first'
		]);
	});

	it('refuses a sign-in page inside a network', async () => {
		const id = await run({ ...wall, sign_in_url: 'http://192.168.1.1/login' });
		expect(await applySiteCheck(SITE, id, 'admin', { asAdmin: true })).toMatchObject({ ok: false });
		expect((await row()).sign_in_first).toBe(false);
	});

	it('refuses the check of another site, and one that did not finish', async () => {
		expect(
			await applySiteCheck(SITE + 1, await run(open), 'admin', { asAdmin: true })
		).toMatchObject({ ok: false });
		expect(
			await applySiteCheck(SITE, await run(open, 'error'), 'admin', { asAdmin: true })
		).toMatchObject({
			ok: false
		});
		expect(await history()).toEqual([]);
	});

	it('saves the check of a user only on a site that is theirs alone', async () => {
		const apply = async () =>
			(await applySiteCheck(SITE, await run(open), 'alex', { asAdmin: false })).ok;
		const site = (set: string) =>
			client.query(`UPDATE job_platforms SET ${set} WHERE id = ${SITE}`);

		await site(`status = 'draft', created_by_user_id = 'sam'`);
		expect(await apply()).toBe(false);
		await site(`status = 'published', created_by_user_id = 'alex'`);
		expect(await apply()).toBe(false);
		await site(`status = 'draft'`);
		await client.query(
			`INSERT INTO search_tasks (id, profile_id, platform_id) VALUES (1, 102, ${SITE})`
		);
		expect(await apply()).toBe(false);
		expect((await row()).unsupported_filters).toEqual({ work_location: ['remote'] });

		await client.query('DELETE FROM search_tasks');
		expect(await apply()).toBe(true);
		expect((await row()).unsupported_filters).toEqual({ work_location: ['hybrid'] });
	});
});
