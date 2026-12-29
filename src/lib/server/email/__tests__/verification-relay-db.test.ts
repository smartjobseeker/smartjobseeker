/**
 * Whose waiting import a forwarded code goes to, against a real database: the
 * owner's own, or a demo's on the owner's device, where the site knows the
 * demo as the owner. Nobody else's.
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

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('../verification-parser', () => ({
	parseVerificationEmail: async () => ({ confidence: 'high', code: '481516' })
}));

const SCRATCH = 'sjs_test_verification_relay';
const TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const OWNER = 101;
const DEMO = 102;
const CONTACT = 103;
const OWNERS_DEVICE = 50;
const OTHER_DEVICE = 51;

describeDb('a forwarded code', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let relay: typeof import('../verification-relay.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(`
			INSERT INTO users (id, email, is_approved, is_demo) VALUES
				('owner', 'owner@example.com', true, false), ('demo', 'demo@example.com', true, true),
				('contact', 'contact@example.com', true, false);
			INSERT INTO profiles (id, user_id, title) VALUES
				(${OWNER}, 'owner', 'A'), (${DEMO}, 'demo', 'B'), (${CONTACT}, 'contact', 'C');
			INSERT INTO api_keys (id, user_id, name, key_hash) VALUES
				(${OWNERS_DEVICE}, 'owner', 'Home NAS', 'hash-1'), (${OTHER_DEVICE}, 'contact', 'Laptop', 'hash-2');
			INSERT INTO verification_email_addresses (profile_id, email_token, full_address) VALUES
				(${OWNER}, '${TOKEN}', 'verify-${TOKEN}@example.com');
			INSERT INTO search_tasks (id, profile_id) VALUES
				(${OWNER}, ${OWNER}), (${DEMO}, ${DEMO}), (${CONTACT}, ${CONTACT});
		`);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		relay = await import('../verification-relay.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM search_task_runs');
		vi.spyOn(console, 'log').mockImplementation(() => {});
	});

	it.each([
		['the owner’s import, on any device', OWNER, OTHER_DEVICE, true],
		['a demo’s import on the owner’s device', DEMO, OWNERS_DEVICE, true],
		['a demo’s import on another device', DEMO, OTHER_DEVICE, false],
		['a contact’s import on the owner’s device', CONTACT, OWNERS_DEVICE, false]
	])('and %s', async (_whose, task, device, reached) => {
		await client.query(
			`INSERT INTO search_task_runs (search_task_id, status, triggered_by, api_key_id, started_at)
			 VALUES ($1, 'blocked', 'user', $2, now())`,
			[task, device]
		);
		await relay.processInboundEmail({
			recipientToken: TOKEN,
			fromAddress: 'someone@example.com',
			subject: null,
			bodyText: '481516',
			bodyHtml: null
		});
		const { rows } = await client.query('SELECT user_response FROM search_task_runs');
		expect(rows).toEqual([{ user_response: reached ? 'continue' : null }]);
	});
});
