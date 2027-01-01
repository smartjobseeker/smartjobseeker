/**
 * The code is what stands between a request and a new device key on an account,
 * so most cases here are refusals.
 */
import { createHash, createHmac } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { users } from '#lib/server/db/schema.ts';

const insertApiKey = vi.fn();
let owner: Record<string, unknown> | undefined;
let asked: SQL | undefined;

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		select: () => ({
			from: (table: unknown) => ({
				where: (condition: SQL) => {
					// The password's own lookup has a database test (code-db.test.ts).
					if (table !== users) return { limit: async () => [] };
					asked = condition;
					return { limit: async () => (owner ? [owner] : []) };
				}
			})
		})
	}
}));
vi.mock('#lib/server/mcp/keys.ts', () => ({ verifyMcpKeyById: vi.fn() }));
vi.mock('#lib/server/auth/api-key.ts', () => ({
	API_KEY_PREFIX: 'sjs_',
	TooManyDevices: class TooManyDevices extends Error {},
	insertApiKey: (...args: unknown[]) => insertApiKey(...args)
}));

/** What was remembered as spent, and for how long. */
const spent = new Map<string, number>();
let redisUp = true;
vi.mock('#lib/server/queue/redis-fail-open.ts', () => ({
	failOpen: async (_what: string, _fallback: string, run: (redis: unknown) => unknown) =>
		redisUp
			? run({
					exists: async (key: string) => (spent.has(key) ? 1 : 0),
					set: async (key: string, _value: string, _px: 'PX', ms: number) => spent.set(key, ms)
				})
			: null
}));

const { CODE_MAX_AGE_MS, redeemDeviceCode, signDeviceCode, verifyDeviceCode } =
	await import('../code');
const { getEnv } = await import('#lib/tools/get-env.ts');
const { signEnrolGrant, verifyEnrolGrant } = await import('#lib/server/mcp/device-enrolment.ts');

const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const GRANT = { userId: 'user-abc', name: 'Home: laptop', challenge: CHALLENGE };
const NOW = 1_760_000_000_000;

beforeEach(() => {
	spent.clear();
	redisUp = true;
	owner = { is_approved: true, deletion_requested_at: null, suspended_at: null };
	insertApiKey
		.mockReset()
		.mockImplementation(async (_user: string, _name: string, key: string) => ({ id: 41, key }));
});

describe('signDeviceCode / verifyDeviceCode', () => {
	it('round-trips, with a colon in the name and a nonce of its own', () => {
		const a = verifyDeviceCode(signDeviceCode(GRANT, NOW), NOW + 1000);
		const b = verifyDeviceCode(signDeviceCode(GRANT, NOW), NOW + 1000);
		expect(a).toMatchObject(GRANT);
		expect(a?.nonce).not.toBe(b?.nonce);
	});

	it('refuses a stale code, and one from the future', () => {
		const code = signDeviceCode(GRANT, NOW);
		expect(verifyDeviceCode(code, NOW + CODE_MAX_AGE_MS)).not.toBeNull();
		expect(verifyDeviceCode(code, NOW + CODE_MAX_AGE_MS + 1)).toBeNull();
		expect(verifyDeviceCode(code, NOW - 1)).toBeNull();
	});

	it('refuses one signed without a time, which would never go stale', () => {
		const payload = `device-sign-in:soon:user-abc:nonce:${CHALLENGE}:Laptop`;
		const signature = createHmac('sha256', getEnv('SJS_AUTH_SECRET'))
			.update(payload)
			.digest('base64url');
		const code = `${Buffer.from(payload).toString('base64url')}.${signature}`;
		expect(verifyDeviceCode(code, NOW)).toBeNull();
	});

	it('refuses a code edited after signing, and garbage', () => {
		const [encoded, signature] = signDeviceCode(GRANT, NOW).split('.');
		const payload = Buffer.from(encoded, 'base64url').toString();
		const edited = Buffer.from(payload.replace('user-abc', 'user-xyz')).toString('base64url');
		for (const bad of [`${edited}.${signature}`, '', 'a', 'a.b', `${encoded}.${signature}.x`]) {
			expect(verifyDeviceCode(bad, NOW), bad).toBeNull();
		}
	});

	it('is not an agent’s enrolment token, nor the other way around', () => {
		const token = signEnrolGrant({ keyId: 9, userId: 'user-abc', name: 'NAS' }, NOW);
		expect(verifyDeviceCode(token, NOW)).toBeNull();
		expect(verifyEnrolGrant(signDeviceCode(GRANT, NOW), NOW)).toBeNull();
	});
});

describe('redeemDeviceCode', () => {
	it('makes a device key for the person who allowed it, under the name they gave', async () => {
		const result = await redeemDeviceCode({ code: signDeviceCode(GRANT), verifier: VERIFIER });
		expect(result).toMatchObject({ ok: true, id: 41, name: 'Home: laptop' });
		const [userId, name, key] = insertApiKey.mock.calls[0];
		expect([userId, name]).toEqual(['user-abc', 'Home: laptop']);
		expect(key).toMatch(/^sjs_[0-9a-f]{64}$/);
		// The account that was looked at is theirs.
		expect(new PgDialect().sqlToQuery(asked!)).toMatchObject({
			sql: '"users"."id" = $1',
			params: ['user-abc']
		});
	});

	it('gives nothing to someone who has the code but did not ask for it', async () => {
		const result = await redeemDeviceCode({
			code: signDeviceCode(GRANT),
			verifier: VERIFIER.replace('dBj', 'dBk')
		});
		expect(result).toMatchObject({ ok: false, status: 401 });
		expect(insertApiKey).not.toHaveBeenCalled();
	});

	it('is single use, also once the device it made was deleted', async () => {
		const code = signDeviceCode(GRANT);
		expect(await redeemDeviceCode({ code, verifier: VERIFIER })).toMatchObject({ ok: true });
		expect(await redeemDeviceCode({ code, verifier: VERIFIER })).toMatchObject({ status: 409 });
		expect(insertApiKey).toHaveBeenCalledTimes(1);
		// Remembered for as long as the code could be traded.
		expect([...spent.values()]).toEqual([CODE_MAX_AGE_MS]);
	});

	it('derives the same key for the same code, so without Redis its row still refuses', async () => {
		redisUp = false;
		const code = signDeviceCode(GRANT);
		await redeemDeviceCode({ code, verifier: VERIFIER });
		insertApiKey.mockImplementationOnce(async (_user, _name, key) => {
			expect(key).toBe(insertApiKey.mock.calls[0][2]);
			throw Object.assign(new Error('dup'), { cause: { code: '23505' } });
		});
		expect(await redeemDeviceCode({ code, verifier: VERIFIER })).toMatchObject({ status: 409 });
	});

	it.each([
		['is gone', undefined],
		['is not approved', { is_approved: false }],
		['was suspended since', { is_approved: true, suspended_at: new Date() }],
		['is being deleted', { is_approved: true, deletion_requested_at: new Date() }]
	])('refuses when the account %s', async (_what, account) => {
		owner = account;
		const result = await redeemDeviceCode({ code: signDeviceCode(GRANT), verifier: VERIFIER });
		expect(result).toMatchObject({ ok: false, status: 403 });
		expect(insertApiKey).not.toHaveBeenCalled();
	});

	it('says so when the account has no room for another device', async () => {
		const { TooManyDevices } = await import('#lib/server/auth/api-key.ts');
		insertApiKey.mockRejectedValue(new TooManyDevices());
		expect(
			await redeemDeviceCode({ code: signDeviceCode(GRANT), verifier: VERIFIER })
		).toMatchObject({
			ok: false,
			status: 409
		});
	});

	it('passes on an error that is not a used code', async () => {
		insertApiKey.mockRejectedValue(new Error('connection lost'));
		await expect(
			redeemDeviceCode({ code: signDeviceCode(GRANT), verifier: VERIFIER })
		).rejects.toThrow('connection lost');
	});
});
