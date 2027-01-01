/**
 * Who gets a device key, where the answer is in a query: against a scratch
 * database built from the migrations. Skipped without SJS_POSTGRES_URL_HOST
 * (test-utils/scratch-db.ts).
 */
import { createHash } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/queue/redis-fail-open.ts', () => ({
	failOpen: async () => 0
}));

const SCRATCH = 'sjs_test_device_code';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

describeDb('a device key', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let code: typeof import('../code.ts');
	let keys: typeof import('#lib/server/auth/api-key.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		vi.stubEnv('SJS_AUTH_SECRET', 'test-secret');
		vi.stubEnv('SJS_CREDENTIALS_KEY', 'a'.repeat(64));
		code = await import('../code.ts');
		keys = await import('#lib/server/auth/api-key.ts');
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true), ('sam', 'sam@example.com', true);
			INSERT INTO accounts (id, "accountId", "providerId", "userId", password, "updatedAt") VALUES
				('a', 'alex', 'credential', 'alex', 'hash', now() - interval '1 day'),
				('b', 'sam', 'credential', 'sam', 'hash', now() - interval '1 day');
		`);
	}, 120_000);

	afterAll(async () => {
		vi.unstubAllEnvs();
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const redeem = (allowed: string) => code.redeemDeviceCode({ code: allowed, verifier: VERIFIER });
	const allow = (userId: string) =>
		code.signDeviceCode({ userId, name: 'Laptop', challenge: CHALLENGE });

	it('is not made from a code that is older than the password', async () => {
		const [before, other] = [allow('alex'), allow('sam')];
		await new Promise((done) => setTimeout(done, 5));
		await client.query(`UPDATE accounts SET "updatedAt" = $1 WHERE id = 'a'`, [new Date()]);
		await new Promise((done) => setTimeout(done, 5));
		expect(await redeem(before)).toMatchObject({ ok: false, status: 401 });
		// Somebody else's new password is no reason.
		expect(await redeem(other)).toMatchObject({ ok: true });
		expect(await redeem(allow('alex'))).toMatchObject({ ok: true });
	});

	it('is refused past the number an account may have, and only to that account', async () => {
		await client.query(
			`INSERT INTO api_keys (user_id, name, key_hash) SELECT 'alex', 'D' || i, 'h' || i FROM generate_series(1, 14) i`
		);
		expect(await redeem(allow('alex'))).toMatchObject({ ok: false, status: 409 });
		await expect(keys.createApiKey('sam', 'NAS')).resolves.toMatchObject({
			id: expect.any(Number)
		});
	});
});
