/**
 * What runs write down about being signed in, against a real database: a scratch
 * one built from the migrations. The last migration also reads it out of the
 * runs there already were, which is SQL nothing else runs on rows.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST, like `task-lock-db.test.ts`. Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_site_sign_ins';
const MIGRATIONS = resolve(import.meta.dirname, '../../../../drizzle');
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

const PROFILE = 101;
const OTHER_PROFILE = 102;
const SITE = 900;
const PUBLIC_SITE = 901;
const NAS = 50;
const LAPTOP = 51;

describeDb('site sign-ins', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let signIns: typeof import('./site-sign-ins.ts');

	beforeAll(async () => {
		admin = new pg.Client({ connectionString: urlFor('postgres') });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin.query(`CREATE DATABASE ${SCRATCH}`);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES
			 (${PROFILE}, 'owner', 'Backend Developer'), (${OTHER_PROFILE}, 'owner', 'Teacher')`
		);
		await client.query(
			`INSERT INTO job_platforms (id, key, name, url, status, login_page_url) VALUES
			 (${SITE}, 'gated', 'Gated Jobs', 'https://jobs.example.com', 'published', 'https://jobs.example.com/login'),
			 (${PUBLIC_SITE}, 'open', 'Open Jobs', 'https://open.example.com', 'published', NULL)`
		);
		await client.query(
			`INSERT INTO api_keys (id, user_id, name, key_hash) VALUES
			 (${NAS}, 'owner', 'Home NAS', 'hash-1'), (${LAPTOP}, 'owner', 'Laptop', 'hash-2')`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		signIns = await import('./site-sign-ins.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM site_sign_ins');
		await client.query('DELETE FROM search_tasks');
	});

	it('keeps each profile and device apart', async () => {
		const here = { profileId: PROFILE, platformId: SITE, apiKeyId: NAS };
		await signIns.noteSignIn(here, true);
		await signIns.noteSignIn(here, true);
		await signIns.noteSignIn({ ...here, apiKeyId: LAPTOP }, true);
		expect((await signIns.signedInDevices(PROFILE, SITE)).sort()).toEqual([NAS, LAPTOP]);
		expect(await signIns.signedInDevices(OTHER_PROFILE, SITE)).toEqual([]);

		await signIns.noteSignIn(here, false);
		expect(await signIns.signedInDevices(PROFILE, SITE)).toEqual([LAPTOP]);
	});

	describe('read out of earlier runs', () => {
		const backfill = readFileSync(resolve(MIGRATIONS, '0159_site_sign_ins.sql'), 'utf8')
			.split('--> statement-breakpoint')
			.at(-1)!;

		async function ran(
			runs: [status: string, kind: string | null, hoursAgo: number][],
			{ site = SITE, mode = 'manual', browser = null as string | null } = {}
		) {
			await client.query(
				`INSERT INTO search_tasks (id, profile_id, platform_id, login_mode, browser_provider)
				 VALUES (7, ${PROFILE}, ${site}, $1, $2)`,
				[mode, browser]
			);
			for (const [status, kind, hoursAgo] of runs) {
				await client.query(
					`INSERT INTO search_task_runs (search_task_id, status, failure_kind, triggered_by, api_key_id, started_at)
					 VALUES (7, $1, $2, 'user', ${NAS}, now() - $3 * interval '1 hour')`,
					[status, kind, hoursAgo]
				);
			}
			await client.query(backfill);
			return signIns.signedInDevices(PROFILE, site);
		}

		it('counts a device whose last run got in', async () => {
			expect(
				await ran([
					['error', 'auth_password', 9],
					['success', null, 5],
					['error', 'timeout', 1]
				])
			).toEqual([NAS]);
		});

		it('leaves out one that last stopped at the sign-in page', async () => {
			expect(
				await ran([
					['success', null, 5],
					['error', 'auth_password', 1]
				])
			).toEqual([]);
		});

		it.each([
			['a site without a sign-in page', { site: PUBLIC_SITE }],
			['a task that does not sign in', { mode: 'none' }],
			['a run in the server’s own browser', { browser: 'local' }]
		])('says nothing about %s', async (_what, task) => {
			expect(await ran([['success', null, 1]], task)).toEqual([]);
		});
	});
});
