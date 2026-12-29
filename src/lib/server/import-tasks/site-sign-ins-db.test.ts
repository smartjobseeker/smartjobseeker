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
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_site_sign_ins';

const MIGRATIONS = resolve(import.meta.dirname, '../../../../drizzle');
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
		admin = await openScratch(SCRATCH);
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

	const signedInOn = async (profile: number, site = SITE) =>
		(await signIns.signInsFound(profile, site))
			.filter((one) => one.signedIn)
			.map((one) => one.apiKeyId)
			.sort();

	it('keeps each profile and device apart', async () => {
		const here = { profileId: PROFILE, platformId: SITE, apiKeyId: NAS };
		await signIns.noteSignIn(here, true);
		await signIns.noteSignIn(here, true);
		await signIns.noteSignIn({ ...here, apiKeyId: LAPTOP }, true);
		expect(await signedInOn(PROFILE)).toEqual([NAS, LAPTOP]);
		expect(await signIns.signInsFound(OTHER_PROFILE, SITE)).toEqual([]);
	});

	it('remembers that a device was signed out, which is not the same as never looked at', async () => {
		const here = { profileId: PROFILE, platformId: SITE, apiKeyId: NAS };
		await signIns.noteSignIn(here, true);
		await signIns.noteSignIn(here, false);
		expect(await signIns.signInsFound(PROFILE, SITE)).toEqual([{ apiKeyId: NAS, signedIn: false }]);
	});

	it('knows a site that asked for an emailed code, whether or not the run got in', async () => {
		await client.query(
			`INSERT INTO search_tasks (id, profile_id, platform_id) VALUES (7, ${PROFILE}, ${SITE})`
		);
		const run = async (status: string, kind: string | null) =>
			(
				await client.query(
					`INSERT INTO search_task_runs (search_task_id, status, failure_kind, triggered_by)
					 VALUES (7, $1, $2, 'user') RETURNING id`,
					[status, kind]
				)
			).rows[0].id;
		const asked = () => signIns.hasAskedForCode(PROFILE, SITE);

		const gotIn = await run('success', null);
		await run('error', 'auth_password');
		expect(await asked()).toBe(false);

		await client.query(
			`INSERT INTO inbound_emails (recipient, handler, from_address, run_id)
			 VALUES ('verify-1@example.com', 'verification-relay', 'a@example.com', ${gotIn})`
		);
		expect(await asked()).toBe(true);
		await client.query('DELETE FROM inbound_emails');
		await run('error', 'auth_verification');
		expect(await asked()).toBe(true);
		expect(await signIns.hasAskedForCode(OTHER_PROFILE, SITE)).toBe(false);
		expect(await signIns.hasAskedForCode(PROFILE, PUBLIC_SITE)).toBe(false);
	});

	describe('which sites are signed in to first', () => {
		const backfill = readFileSync(resolve(MIGRATIONS, '0165_site_sign_in_first.sql'), 'utf8')
			.split('--> statement-breakpoint')
			.at(-1)!;
		const afterTasks = async (...modes: string[]) => {
			await client.query('UPDATE job_platforms SET sign_in_first = false');
			for (const mode of modes) {
				await client.query(
					`INSERT INTO search_tasks (profile_id, platform_id, login_mode) VALUES
					 (${PROFILE}, ${SITE}, $1), (${PROFILE}, ${PUBLIC_SITE}, $1)`,
					[mode]
				);
			}
			await client.query(backfill);
			const { rows } = await client.query('SELECT id FROM job_platforms WHERE sign_in_first');
			return rows.map((row) => row.id);
		};

		it('are those with a sign-in page', async () => {
			expect(await afterTasks()).toEqual([SITE]);
			expect(await afterTasks('manual', 'none')).toEqual([SITE]);
		});

		it('are not those every task went into without signing in', async () => {
			expect(await afterTasks('none', 'none')).toEqual([]);
		});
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
			return signedInOn(PROFILE, site);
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
