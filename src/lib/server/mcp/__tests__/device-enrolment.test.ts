/**
 * Tests for the device enrolment token.
 *
 * The token is the only thing between a request and a new device key on the
 * account, so most cases here are refusals: a token edited after signing,
 * another grant's signature, a stale token, a second trade, and an issuing key
 * that no longer may.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyMcpKeyById = vi.fn();
const insertApiKey = vi.fn();
const countAwaitingConfirmation = vi.fn();
const tellOwnerOfWaitingDevice = vi.fn();

vi.mock('../keys.ts', () => ({ verifyMcpKeyById: (id: number) => verifyMcpKeyById(id) }));
vi.mock('#lib/server/auth/api-key.ts', () => ({
	API_KEY_PREFIX: 'sjs_',
	TooManyDevices: class TooManyDevices extends Error {},
	insertApiKey: (...args: unknown[]) => insertApiKey(...args),
	countAwaitingConfirmation: (id: string) => countAwaitingConfirmation(id)
}));
vi.mock('../device-waiting-notice.ts', () => ({
	tellOwnerOfWaitingDevice: (...args: unknown[]) => tellOwnerOfWaitingDevice(...args)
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

const { ENROL_MAX_AGE_MS, deviceKeyFor, redeemEnrolToken, signEnrolGrant, verifyEnrolGrant } =
	await import('../device-enrolment');
const { signJobsGrant } = await import('../upload-grants');

const NONCE = '0b6f6a5e-6a3c-4b8e-9a51-3f1d2c4b5a69';
const GRANT = { keyId: 9, userId: 'user-abc', name: 'Home NAS', nonce: NONCE };
const NOW = 1_760_000_000_000;

function tamper(token: string, edit: (payload: string) => string): string {
	const [encoded, signature] = token.split('.');
	const payload = Buffer.from(encoded, 'base64url').toString('utf8');
	return `${Buffer.from(edit(payload)).toString('base64url')}.${signature}`;
}

describe('signEnrolGrant / verifyEnrolGrant', () => {
	it('round-trips the grant', () => {
		expect(verifyEnrolGrant(signEnrolGrant(GRANT, NOW), NOW + 1000)).toEqual(GRANT);
	});

	it('keeps a name containing colons', () => {
		const grant = { ...GRANT, name: 'NAS: rack 2' };
		expect(verifyEnrolGrant(signEnrolGrant(grant, NOW), NOW)?.name).toBe('NAS: rack 2');
	});

	it('draws a fresh nonce when none is given', () => {
		const { nonce: _, ...rest } = GRANT;
		const a = verifyEnrolGrant(signEnrolGrant(rest, NOW), NOW);
		const b = verifyEnrolGrant(signEnrolGrant(rest, NOW), NOW);
		expect(a?.nonce).toMatch(/^[0-9a-f-]{36}$/);
		expect(a?.nonce).not.toBe(b?.nonce);
	});

	it('refuses a token past its hour, and one from the future', () => {
		const token = signEnrolGrant(GRANT, NOW);
		expect(verifyEnrolGrant(token, NOW + ENROL_MAX_AGE_MS)).not.toBeNull();
		expect(verifyEnrolGrant(token, NOW + ENROL_MAX_AGE_MS + 1)).toBeNull();
		expect(verifyEnrolGrant(token, NOW - 1)).toBeNull();
	});

	it('refuses a payload edited after signing', () => {
		const token = signEnrolGrant(GRANT, NOW);
		expect(
			verifyEnrolGrant(
				tamper(token, (p) => p.replace(':9:', ':10:')),
				NOW
			)
		).toBeNull();
		expect(
			verifyEnrolGrant(
				tamper(token, (p) => p.replace('user-abc', 'user-xyz')),
				NOW
			)
		).toBeNull();
	});

	it('refuses an upload grant, whose signature is just as real', () => {
		const jobs = signJobsGrant({ keyId: 9, profileId: 1, uploadId: NONCE }, 'a.csv', NOW);
		expect(verifyEnrolGrant(jobs, NOW)).toBeNull();
	});

	it('refuses garbage', () => {
		for (const bad of ['', 'abc', 'a.b', 'a.b.c', '.', signEnrolGrant(GRANT, NOW) + '.x']) {
			expect(verifyEnrolGrant(bad, NOW), bad).toBeNull();
		}
	});
});

describe('deviceKeyFor', () => {
	it('has a device key’s shape, and is the same for the same nonce', () => {
		expect(deviceKeyFor(NONCE)).toMatch(/^sjs_[0-9a-f]{64}$/);
		expect(deviceKeyFor(NONCE)).toBe(deviceKeyFor(NONCE));
		expect(deviceKeyFor(NONCE)).not.toBe(deviceKeyFor(NONCE.replace('0b6f', '1b6f')));
	});
});

describe('redeemEnrolToken', () => {
	beforeEach(() => {
		verifyMcpKeyById.mockReset();
		insertApiKey.mockReset();
		countAwaitingConfirmation.mockReset().mockResolvedValue(0);
		tellOwnerOfWaitingDevice.mockReset();
		spent.clear();
		redisUp = true;
		verifyMcpKeyById.mockResolvedValue({
			keyId: 9,
			userId: 'user-abc',
			scope: 'write',
			name: 'Claude'
		});
		insertApiKey.mockImplementation((_u: string, _n: string, key: string) =>
			Promise.resolve({ id: 41, key })
		);
	});

	it('makes the derived key, named as the agent said, on the user who issued it', async () => {
		const result = await redeemEnrolToken(signEnrolGrant(GRANT));
		expect(result).toEqual({ ok: true, apiKeyId: 41, key: deviceKeyFor(NONCE), name: 'Home NAS' });
		expect(insertApiKey).toHaveBeenCalledWith(
			'user-abc',
			'Home NAS',
			deviceKeyFor(NONCE),
			undefined,
			true
		);
	});

	it('leaves the device waiting for its owner, and tells them which app made it', async () => {
		await redeemEnrolToken(signEnrolGrant(GRANT));
		expect(insertApiKey.mock.calls[0][4]).toBe(true);
		expect(tellOwnerOfWaitingDevice).toHaveBeenCalledWith('user-abc', {
			device: 'Home NAS',
			app: 'Claude'
		});
	});

	it('makes no more devices while five wait, and spends no token on the refusal', async () => {
		countAwaitingConfirmation.mockResolvedValue(5);
		const token = signEnrolGrant(GRANT);
		expect(await redeemEnrolToken(token)).toMatchObject({ ok: false, status: 409 });
		expect(insertApiKey).not.toHaveBeenCalled();
		expect(tellOwnerOfWaitingDevice).not.toHaveBeenCalled();

		countAwaitingConfirmation.mockResolvedValue(4);
		expect(await redeemEnrolToken(token)).toMatchObject({ ok: true });
	});

	it('refuses a second trade, which lands on a key that exists', async () => {
		insertApiKey.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
		const result = await redeemEnrolToken(signEnrolGrant(GRANT));
		expect(result).toMatchObject({ ok: false, status: 409 });
	});

	it('refuses a second trade after the device was deleted, and its key with it', async () => {
		const token = signEnrolGrant(GRANT);
		expect(await redeemEnrolToken(token)).toMatchObject({ ok: true });
		expect([...spent.values()]).toEqual([ENROL_MAX_AGE_MS]);
		// The insert would succeed again: nothing holds the key's hash any more.
		expect(await redeemEnrolToken(token)).toMatchObject({ ok: false, status: 409 });
		expect(insertApiKey).toHaveBeenCalledTimes(1);
	});

	it('leaves a token good when making the key failed, and works without Redis', async () => {
		const token = signEnrolGrant(GRANT);
		insertApiKey.mockRejectedValueOnce(new Error('connection lost'));
		await expect(redeemEnrolToken(token)).rejects.toThrow('connection lost');
		redisUp = false;
		expect(await redeemEnrolToken(token)).toMatchObject({ ok: true });
	});

	it('refuses when the issuing key is gone, or belongs to someone else', async () => {
		verifyMcpKeyById.mockResolvedValue(null);
		expect(await redeemEnrolToken(signEnrolGrant(GRANT))).toMatchObject({ status: 403 });

		verifyMcpKeyById.mockResolvedValue({ keyId: 9, userId: 'someone-else', scope: 'write' });
		expect(await redeemEnrolToken(signEnrolGrant(GRANT))).toMatchObject({ status: 403 });
		expect(insertApiKey).not.toHaveBeenCalled();
	});

	it('refuses when the issuing key was narrowed to read', async () => {
		verifyMcpKeyById.mockResolvedValue({ keyId: 9, userId: 'user-abc', scope: 'read' });
		expect(await redeemEnrolToken(signEnrolGrant(GRANT))).toMatchObject({ status: 403 });
		expect(insertApiKey).not.toHaveBeenCalled();
	});

	it('serves a propose key', async () => {
		verifyMcpKeyById.mockResolvedValue({ keyId: 9, userId: 'user-abc', scope: 'propose' });
		expect(await redeemEnrolToken(signEnrolGrant(GRANT))).toMatchObject({ ok: true });
	});

	it('refuses a stale token before asking for any key', async () => {
		const result = await redeemEnrolToken(signEnrolGrant(GRANT, NOW), NOW + ENROL_MAX_AGE_MS + 1);
		expect(result).toMatchObject({ ok: false, status: 401 });
		expect(verifyMcpKeyById).not.toHaveBeenCalled();
	});

	it('says so when the account has no room for another device', async () => {
		const { TooManyDevices } = await import('#lib/server/auth/api-key.ts');
		insertApiKey.mockRejectedValue(new TooManyDevices());
		expect(await redeemEnrolToken(signEnrolGrant(GRANT))).toMatchObject({
			ok: false,
			status: 409
		});
	});

	it('passes on an error that is not a spent token', async () => {
		insertApiKey.mockRejectedValue(new Error('connection lost'));
		await expect(redeemEnrolToken(signEnrolGrant(GRANT))).rejects.toThrow('connection lost');
	});
});
