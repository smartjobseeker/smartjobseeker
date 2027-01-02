/**
 * Suspension revokes access the way an erasure request does, and only once.
 *
 * The property worth pinning is the guard on the first write: a second
 * suspend must not move `suspended_at` or revoke again, and a suspend of an
 * account that is not there must not revoke anything. The DB is mocked, so this
 * proves the operations issued, not what Postgres does with them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Op = { kind: 'update' | 'delete'; table: string; values?: Record<string, unknown> };
const ops: Op[] = [];
/** rowCount for the next `users` update. */
let usersUpdated = 1;

vi.mock('drizzle-orm', () => ({
	eq: (a: unknown, b: unknown) => ({ op: 'eq', a, b }),
	and: (...a: unknown[]) => ({ op: 'and', a }),
	isNull: (a: unknown) => ({ op: 'isNull', a }),
	isNotNull: (a: unknown) => ({ op: 'isNotNull', a }),
	lte: (a: unknown, b: unknown) => ({ op: 'lte', a, b }),
	sql: Object.assign(() => ({ op: 'sql' }), { raw: () => ({ op: 'raw' }) })
}));

vi.mock('#lib/server/db/schema.ts', () => {
	// vitest checks a mock's exports by name, so the tables are listed rather
	// than conjured by a proxy. Columns are addressed as `table.col`.
	const names = [
		'account_deletions',
		'api_keys',
		'billing_customers',
		'credential_shares',
		'credit_purchases',
		'demo_links',
		'device_shares',
		'import_logs',
		'mcp_keys',
		'mcp_oauth_codes',
		'notifications',
		'profiles',
		'search_tasks',
		'sent_emails',
		'sessions',
		'subscriptions',
		'user_feedback',
		'users'
	];
	const out: Record<string, unknown> = {};
	for (const n of names) {
		out[n] = new Proxy(
			{ __table: n },
			{ get: (_t, k) => (k === '__table' ? n : `${n}.${String(k)}`) }
		);
	}
	return out;
});

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		update: (t: { __table: string }) => ({
			set: (v: Record<string, unknown>) => ({
				where: () => {
					ops.push({ kind: 'update', table: t.__table, values: v });
					// Awaitable as it is, or through `.returning()` for the rows.
					return Object.assign(
						Promise.resolve({ rowCount: t.__table === 'users' ? usersUpdated : 1 }),
						{ returning: () => Promise.resolve(t.__table === 'api_keys' ? [{ id: 7 }] : []) }
					);
				}
			})
		}),
		delete: (t: { __table: string }) => ({
			where: () => {
				ops.push({ kind: 'delete', table: t.__table });
				return Object.assign(Promise.resolve({ rowCount: 1 }), {
					returning: () => Promise.resolve(t.__table === 'device_shares' ? [{ apiKeyId: 12 }] : [])
				});
			}
		})
	}
}));

const disconnectDevice = vi.hoisted(() => vi.fn());
const endDeviceUse = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/tunnel-control.ts', () => ({ disconnectDevice }));
const unpinTasksFromDevice = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse }));
vi.mock('#lib/server/device-shares.ts', () => ({ unpinTasksFromDevice }));

vi.mock('#lib/server/profile/delete.ts', () => ({ deleteProfile: vi.fn() }));
vi.mock('#lib/server/uploads/reap.ts', () => ({
	collectUserFileRefs: vi.fn(),
	reapFileRefs: vi.fn()
}));

const { suspendAccount, unsuspendAccount } = await import('../suspend');

beforeEach(() => {
	ops.length = 0;
	usersUpdated = 1;
	disconnectDevice.mockClear();
	endDeviceUse.mockClear();
});

describe('suspendAccount', () => {
	it('stamps the account first, then revokes its access', async () => {
		await expect(suspendAccount('u1', ' chargeback ')).resolves.toBe(true);

		expect(ops[0]).toMatchObject({ kind: 'update', table: 'users' });
		expect(ops[0].values).toMatchObject({ suspended_reason: 'chargeback' });
		expect(ops[0].values?.suspended_at).toBeInstanceOf(Date);

		const touched = ops.slice(1).map((o) => `${o.kind}:${o.table}`);
		expect(touched).toEqual([
			'delete:sessions',
			'update:api_keys',
			'delete:mcp_oauth_codes',
			'update:mcp_keys',
			'delete:device_shares',
			'delete:credential_shares',
			'update:demo_links',
			'update:search_tasks'
		]);
	});

	it('drops the devices that are connected on the keys it revoked', async () => {
		await suspendAccount('u1', 'abuse');
		// The mock's api_keys update returns one revoked key, id 7.
		expect(disconnectDevice).toHaveBeenCalledTimes(1);
		expect(disconnectDevice).toHaveBeenCalledWith(7);
	});

	it('closes what the account has open on a device that was shared with it', async () => {
		await suspendAccount('u1', 'x');
		expect(endDeviceUse).toHaveBeenCalledWith(12, 'u1');
		// Nor do its tasks run there again once it is shared anew (SEC-128).
		expect(unpinTasksFromDevice).toHaveBeenCalledWith(12, 'u1');
	});

	it('pauses searches at the suspension time', async () => {
		await suspendAccount('u1', 'abuse');
		const at = ops[0].values?.suspended_at;
		const searches = ops.find((o) => o.table === 'search_tasks');
		expect(searches?.values).toEqual({ is_active: false, user_paused_at: at });
	});

	it('stores no reason rather than an empty one', async () => {
		await suspendAccount('u1', '   ');
		expect(ops[0].values?.suspended_reason).toBeNull();
	});

	it('revokes nothing when the account is missing or already suspended', async () => {
		usersUpdated = 0;
		await expect(suspendAccount('u1', 'again')).resolves.toBe(false);
		expect(ops.map((o) => o.table)).toEqual(['users']);
	});
});

describe('unsuspendAccount', () => {
	it('clears the date and the reason, and restores nothing else', async () => {
		await expect(unsuspendAccount('u1')).resolves.toBe(true);
		expect(ops).toEqual([
			{
				kind: 'update',
				table: 'users',
				values: { suspended_at: null, suspended_reason: null, updatedAt: expect.any(Date) }
			}
		]);
	});

	it('says so when the account was not suspended', async () => {
		usersUpdated = 0;
		await expect(unsuspendAccount('u1')).resolves.toBe(false);
	});
});
