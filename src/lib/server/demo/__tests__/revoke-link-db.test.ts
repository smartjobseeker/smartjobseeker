/**
 * Revoking a demo link shuts its account out at once, and nobody else's
 * (SEC-044). Against a scratch database, like `run-cap-db.test.ts`; skipped
 * without SJS_POSTGRES_URL_HOST.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
const endDeviceUse = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse }));

const SCRATCH = 'sjs_test_demo_revoke';

describeDb('revokeDemoLink', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let revokeDemoLink: typeof import('../links').revokeDemoLink;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ revokeDemoLink } = await import('../links'));
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		endDeviceUse.mockClear();
		await client.query('DELETE FROM demo_links');
		await client.query('DELETE FROM users');
		await client.query(
			`INSERT INTO users (id, email, is_demo, is_approved) VALUES
				('host', 'host@example.com', false, true), ('other', 'other@example.com', false, true),
				('demo-1', 'demo1@example.com', true, true), ('demo-2', 'demo2@example.com', true, true)`
		);
		await client.query(
			`INSERT INTO api_keys (id, user_id, name, key_hash) VALUES
				(1, 'host', 'Home NAS', 'a'), (2, 'demo-1', 'Theirs', 'b'), (3, 'demo-2', 'Theirs', 'c')`
		);
		await client.query(
			`INSERT INTO device_shares (api_key_id, shared_with) VALUES (1, 'demo-1'), (1, 'demo-2')`
		);
		await client.query(
			`INSERT INTO sessions (id, "userId", token, "expiresAt") VALUES
				('s1', 'demo-1', 't1', now() + interval '1 day'),
				('s2', 'demo-2', 't2', now() + interval '1 day')`
		);
		await client.query(
			`INSERT INTO demo_links (id, token, created_by, ttl_seconds, expires_at, demo_user_id) VALUES
				(1, 'l1', 'host', 86400, now() + interval '1 day', 'demo-1'),
				(2, 'l2', 'host', 86400, now() + interval '1 day', 'demo-2')`
		);
	});

	/** Who can still do something, in each of the ways there are. */
	const left = async () => {
		const of = async (query: string) => (await client.query(query)).rows.map((row) => row.who);
		return {
			signedIn: await of('SELECT "userId" AS who FROM sessions ORDER BY 1'),
			sharedWith: await of('SELECT shared_with AS who FROM device_shares ORDER BY 1'),
			approved: await of('SELECT id AS who FROM users WHERE is_approved ORDER BY 1'),
			keys: await of('SELECT user_id AS who FROM api_keys WHERE NOT revoked ORDER BY 1')
		};
	};

	it('shuts out the account of that link, now', async () => {
		await revokeDemoLink(1, 'host');
		expect(await left()).toEqual({
			signedIn: ['demo-2'],
			sharedWith: ['demo-2'],
			approved: ['demo-2', 'host', 'other'],
			keys: ['demo-2', 'host']
		});
		expect(endDeviceUse).toHaveBeenCalledExactlyOnceWith(1, 'demo-1');
		// The sweep still takes it, once more.
		expect((await client.query('SELECT status FROM demo_links ORDER BY id')).rows).toEqual([
			{ status: 'revoked' },
			{ status: 'active' }
		]);
	});

	it('does nothing for a link somebody else made', async () => {
		const before = await left();
		await revokeDemoLink(1, 'other');
		expect(await left()).toEqual(before);
	});
});
