/**
 * A demo's import tasks are set to the device of its link, since a shared device
 * runs only the tasks that are set to it. Against a scratch database; skipped
 * without SJS_POSTGRES_URL_HOST.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/auth/better-auth.ts', () => ({ auth: { api: {} } }));

const online = vi.hoisted(() => ({ devices: [] as { apiKeyId: number; ownerOnly?: boolean }[] }));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	fetchUserSjsBrowserStatus: async () => online
}));

const SCRATCH = 'sjs_test_demo_device';

describeDb('setTasksToLinkDevice', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let setTasksToLinkDevice: typeof import('../provision').setTasksToLinkDevice;
	let resumeDemoUser: typeof import('../provision').resumeDemoUser;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ setTasksToLinkDevice, resumeDemoUser } = await import('../provision'));
		await client.query(`
			INSERT INTO users (id, email, is_demo, is_approved) VALUES
				('host', 'host@example.com', false, true), ('demo', 'demo@example.com', true, true);
			INSERT INTO api_keys (id, user_id, name, key_hash) VALUES
				(1, 'host', 'NAS', 'a'), (2, 'host', 'Server', 'b');
			INSERT INTO profiles (id, user_id, title) VALUES
				(101, 'demo', 'Developer'), (102, 'host', 'Developer');
			INSERT INTO demo_links (id, token, created_by, ttl_seconds, expires_at) VALUES
				(1, 'l1', 'host', 86400, now()), (2, 'l2', 'host', 86400, now());
			INSERT INTO demo_link_devices (demo_link_id, api_key_id) VALUES (1, 1);
			INSERT INTO search_tasks (id, profile_id, sjsbrowser_api_key) VALUES
				(1, 101, NULL), (2, 101, 2), (3, 102, NULL);
		`);
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it("sets the demo's own tasks that have none, and nobody else's", async () => {
		const devices = async () =>
			(
				await client.query('SELECT sjsbrowser_api_key AS device FROM search_tasks ORDER BY id')
			).rows.map((row) => row.device);
		await setTasksToLinkDevice({ id: 2 } as never, 101);
		expect(await devices()).toEqual([null, 2, null]);
		await setTasksToLinkDevice({ id: 1 } as never, 101);
		expect(await devices()).toEqual([1, 2, null]);
	});

	const deviceOfTask = async () =>
		(await client.query('SELECT sjsbrowser_api_key AS device FROM search_tasks WHERE id = 1'))
			.rows[0].device;

	it('sets them on a demo from before, when its link is opened again', async () => {
		await client.query('UPDATE search_tasks SET sjsbrowser_api_key = NULL WHERE id = 1');
		vi.stubEnv('SJS_AUTH_SECRET', 'test-secret');
		await resumeDemoUser({ id: 1, token: 'l1', demo_user_id: 'demo' } as never);
		expect(await deviceOfTask()).toBe(1);
	});

	it.each([
		['the one that is connected', [{ apiKeyId: 2 }], 2],
		['one that is off before one that refuses', [{ apiKeyId: 1, ownerOnly: true }], 2],
		['the first when none is connected', [], 1]
	])('takes, of two devices, %s', async (_, devices, device) => {
		await client.query(`
			INSERT INTO demo_link_devices (demo_link_id, api_key_id) VALUES (1, 2) ON CONFLICT DO NOTHING;
			UPDATE search_tasks SET sjsbrowser_api_key = NULL WHERE id = 1`);
		online.devices = devices;
		await setTasksToLinkDevice({ id: 1, created_by: 'host' } as never, 101);
		expect(await deviceOfTask()).toBe(device);
	});
});
