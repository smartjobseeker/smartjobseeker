/**
 * Device invites against a real database, a scratch one built from the
 * migrations: a link goes to one person, its owner hears who, and an invite
 * nobody used yet can be taken back by its owner alone (SEC-043).
 *
 * Needs SJS_POSTGRES_URL_HOST, like `import-tasks/task-lock-db.test.ts`.
 * Skipped without it.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse: vi.fn() }));

const SCRATCH = 'sjs_test_device_invites';
const DEVICE = 50;

describeDb('device invites', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let shares: typeof import('#lib/server/device-shares.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, name) VALUES
				('owner', 'alex.morgan@example.com', 'Alex Morgan'),
				('one', 'one@example.com', 'Sam One'), ('two', 'two@example.com', NULL)`
		);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		shares = await import('#lib/server/device-shares.ts');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		await client.query('DELETE FROM verifications');
		await client.query('DELETE FROM notifications');
		await client.query('DELETE FROM api_keys');
		await client.query(
			`INSERT INTO api_keys (id, user_id, name, key_hash) VALUES (${DEVICE}, 'owner', 'Home NAS', 'x')`
		);
	});

	const invite = async () => (await shares.createDeviceInvite(DEVICE, 'owner')).token!;
	const sharedWith = async () =>
		(await client.query('SELECT shared_with FROM device_shares')).rows.map((r) => r.shared_with);

	it('go to one of two who accept at once', async () => {
		const token = await invite();
		const accepted = await Promise.all(
			['one', 'two'].map((user) => shares.acceptDeviceInvite(token, user))
		);
		expect(accepted.filter((result) => result.success)).toHaveLength(1);
		expect(await sharedWith()).toHaveLength(1);
	});

	it('tell their owner who used them', async () => {
		await shares.acceptDeviceInvite(await invite(), 'one');
		const told = await client.query(`SELECT * FROM notifications WHERE user_id = 'owner'`);
		expect(told.rows).toMatchObject([
			{
				title: 'Your invite link for "Home NAS" was used',
				message: expect.stringContaining('Sam One (one@example.com)'),
				link: '/jobs/import/devices'
			}
		]);
	});

	it('stay usable when nothing came of accepting', async () => {
		const token = await invite();
		expect(await shares.acceptDeviceInvite(token, 'owner')).toMatchObject({ success: false });
		await client.query('UPDATE api_keys SET revoked = true');
		expect(await shares.acceptDeviceInvite(token, 'one')).toMatchObject({ success: false });
		await client.query('UPDATE api_keys SET revoked = false');
		expect(await shares.acceptDeviceInvite(token, 'one')).toEqual({ success: true });
	});

	it('are listed for their owner while they are open, without the link', async () => {
		const token = await invite();
		const [open, ...more] = await shares.listOpenDeviceInvites('owner');
		expect(more).toEqual([]);
		expect(open).toMatchObject({ deviceName: 'Home NAS', expiresAt: expect.any(Date) });
		expect(JSON.stringify(open)).not.toContain(token);
		expect(await shares.listOpenDeviceInvites('one')).toEqual([]);

		await client.query(`UPDATE verifications SET "expiresAt" = now() - interval '1 minute'`);
		expect(await shares.listOpenDeviceInvites('owner')).toEqual([]);
	});

	it('are taken back by their owner alone, and then no longer work', async () => {
		const token = await invite();
		const [{ id }] = await shares.listOpenDeviceInvites('owner');
		expect(await shares.cancelDeviceInvite(id, 'one')).toBe(false);
		expect(await shares.listOpenDeviceInvites('owner')).toHaveLength(1);

		expect(await shares.cancelDeviceInvite(id, 'owner')).toBe(true);
		expect(await shares.acceptDeviceInvite(token, 'one')).toMatchObject({ success: false });
		expect(await sharedWith()).toEqual([]);
		expect(await shares.cancelDeviceInvite(id, 'owner')).toBe(false);
	});

	it('leave what else is kept in that table alone', async () => {
		await client.query(
			`INSERT INTO verifications (id, identifier, value, "expiresAt")
			 VALUES ('other', 'invite:owner', '{"inviterId":"owner"}', now() + interval '1 day')`
		);
		expect(await shares.cancelDeviceInvite('other', 'owner')).toBe(false);
	});
});
