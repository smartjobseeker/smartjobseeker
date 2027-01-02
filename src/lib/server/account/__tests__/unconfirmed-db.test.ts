/**
 * Which accounts go because their address was never confirmed, and what they
 * leave behind (SEC-132). Against a scratch database; skipped without
 * SJS_POSTGRES_URL_HOST.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
const forget = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/billing/subscription.ts', () => ({
	cancelSubscriptionsForAccount: vi.fn(),
	forgetBillingCustomers: forget
}));
vi.mock('#lib/server/device-shares.ts', () => ({ unpinTasksFromDevice: vi.fn() }));
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse: vi.fn() }));
vi.mock('#lib/server/account/revoke-keys.ts', () => ({
	dropDevices: vi.fn(),
	revokeKeys: vi.fn()
}));

const SCRATCH = 'sjs_test_unconfirmed';

describeDb('removeUnconfirmedAccounts', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let remove: typeof import('../unconfirmed.ts').removeUnconfirmedAccounts;
	let eraseAccount: typeof import('../delete.ts').eraseAccount;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ removeUnconfirmedAccounts: remove } = await import('../unconfirmed.ts'));
		({ eraseAccount } = await import('../delete.ts'));
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		forget.mockReset();
		for (const t of ['user_feedback', 'verifications', 'account_deletions', 'users']) {
			await client.query(`DELETE FROM ${t}`);
		}
	});

	/** An account of 20 days old that nobody confirmed, but for what `set` says. */
	async function account(id: string, set = '') {
		await client.query(
			`INSERT INTO users (id, email, "emailVerified", "createdAt", "updatedAt")
			 VALUES ($1, $1 || '@example.com', false, now() - interval '20 days', now() - interval '20 days')`,
			[id]
		);
		if (set) await client.query(`UPDATE users SET ${set} WHERE id = $1`, [id]);
	}
	const left = async () =>
		(await client.query('SELECT id FROM users ORDER BY id')).rows.map((r) => r.id);

	it('takes those past their days, and says so without a name', async () => {
		await account('old');
		await account('unset', '"emailVerified" = NULL');
		await account('recent', `"createdAt" = now() - interval '13 days', "updatedAt" = NULL`);
		expect(await remove()).toEqual({ due: 2, erased: 2, failed: [] });
		expect(await left()).toEqual(['recent']);
		const { rows } = await client.query('SELECT requested_by FROM account_deletions');
		expect(rows).toEqual([{ requested_by: 'unconfirmed' }, { requested_by: 'unconfirmed' }]);
	});

	it.each([
		['is confirmed', '"emailVerified" = true'],
		['was used before confirming was asked for', `last_seen_at = now() - interval '300 days'`],
		['an admin changed lately, as an approval does', '"updatedAt" = now()'],
		['is suspended', 'suspended_at = now()'],
		['waits out its own deletion', 'deletion_requested_at = now()'],
		['is a demo', 'is_demo = true'],
		['is the demo template', 'is_demo_template = true'],
		['is an admin', 'is_admin = true'],
		['is staff', 'is_staff = true'],
		['has no date', '"createdAt" = NULL, "updatedAt" = NULL']
	])('leaves one that %s', async (_what, set) => {
		await account('alex', set);
		expect(await remove()).toMatchObject({ due: 0, erased: 0 });
		expect(await left()).toEqual(['alex']);
	});

	it.each([
		['lifts its suspension', 'suspended_at = now()'],
		['cancels its deletion', 'deletion_requested_at = now()']
	])('gives one the full days again when an admin %s', async (_what, set) => {
		const { cancelAccountDeletion } = await import('../delete.ts');
		const { unsuspendAccount } = await import('../suspend.ts');
		await account('alex', set);
		const undone = [await unsuspendAccount('alex'), await cancelAccountDeletion('alex')];
		expect(undone.filter(Boolean)).toHaveLength(1);
		expect((await remove()).due).toBe(0);
	});

	it('leaves one with a profile', async () => {
		await account('alex');
		await client.query(`INSERT INTO profiles (user_id, name) VALUES ('alex', 'Alex')`);
		expect((await remove()).due).toBe(0);
		await client.query('DELETE FROM profiles');
	});

	it('leaves one that an invite is out for, until the invite ends', async () => {
		await account('alex');
		await client.query(
			`INSERT INTO verifications (id, identifier, value, "expiresAt")
			 VALUES ('i', 'invite', '{"token":"t","accountId":"alex"}', now() + interval '1 day')`
		);
		expect((await remove()).due).toBe(0);
		await client.query(`UPDATE verifications SET "expiresAt" = now() - interval '1 minute'`);
		expect((await remove()).erased).toBe(1);
	});

	it('keeps them all with the days set to 0', async () => {
		await account('alex');
		expect((await remove({ days: 0 })).due).toBe(0);
		expect(await left()).toEqual(['alex']);
	});

	it('tries again the next day when one could not be removed, and goes on with the rest', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await account('one');
		await account('two');
		forget.mockRejectedValueOnce(new Error('down'));
		expect(await remove()).toMatchObject({ due: 2, erased: 1, failed: [{ error: 'down' }] });
		expect(await remove()).toMatchObject({ due: 1, erased: 1 });
	});

	it('leaves one that is confirmed while the others go', async () => {
		await account('one');
		await account('two');
		forget.mockImplementationOnce(async (id: string) => {
			await client.query('UPDATE users SET "emailVerified" = true WHERE id <> $1', [id]);
		});
		expect(await remove()).toMatchObject({ due: 1, erased: 1, failed: [] });
		const { rows } = await client.query('SELECT "emailVerified", deletion_requested_at FROM users');
		expect(rows).toEqual([{ emailVerified: true, deletion_requested_at: null }]);
	});

	describe('what others hold under the address, which the account never proved its own', () => {
		beforeEach(async () => {
			await client.query(
				`INSERT INTO users (id, email, "emailVerified", last_seen_at) VALUES ('sam', 'sam@example.com', true, now())`
			);
			await account('alex');
			await client.query(
				`INSERT INTO user_feedback (channel, category, message, contact_email, account_user_id)
				 VALUES ('email', 'support', 'Help', 'Alex@example.com', 'alex')`
			);
			await client.query(
				`INSERT INTO contacts (requester_id, recipient_id, recipient_email) VALUES ('sam', 'alex', NULL)`
			);
		});
		const tickets = async () =>
			(await client.query('SELECT contact_email, account_user_id FROM user_feedback')).rows;

		it('stays, and waits for the address', async () => {
			expect((await remove()).erased).toBe(1);
			expect(await tickets()).toEqual([
				{ contact_email: 'Alex@example.com', account_user_id: null }
			]);
			expect(
				(await client.query('SELECT recipient_id, recipient_email, status FROM contacts')).rows
			).toEqual([{ recipient_id: null, recipient_email: 'alex@example.com', status: 'pending' }]);
		});

		it('parts with no request but its own, and doubles none', async () => {
			await client.query(`INSERT INTO users (id, email) VALUES ('robin', 'robin@example.com')`);
			await client.query(
				`INSERT INTO contacts (requester_id, recipient_id, recipient_email)
				 VALUES ('robin', 'sam', NULL), ('sam', NULL, 'alex@example.com')`
			);
			expect((await remove()).erased).toBe(1);
			const { rows } = await client.query(
				'SELECT recipient_id, recipient_email FROM contacts ORDER BY recipient_id'
			);
			expect(rows).toEqual([
				{ recipient_id: 'sam', recipient_email: null },
				{ recipient_id: null, recipient_email: 'alex@example.com' }
			]);
		});

		it('goes with an account that was used, from before confirming was asked for', async () => {
			await client.query(`UPDATE users SET last_seen_at = now() WHERE id = 'alex'`);
			await eraseAccount('alex');
			expect(await tickets()).toEqual([]);
		});

		it('stays too when an admin deletes the account', async () => {
			await eraseAccount('alex', { by: 'admin' });
			expect(await tickets()).toHaveLength(1);
		});

		it('goes with an account that did prove it', async () => {
			await client.query(`UPDATE users SET "emailVerified" = true WHERE id = 'alex'`);
			await eraseAccount('alex');
			expect(await tickets()).toEqual([]);
			expect((await client.query('SELECT 1 FROM contacts')).rows).toEqual([]);
		});
	});
});
