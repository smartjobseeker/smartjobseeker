/**
 * Tests for what is left of account sharing: reading the rows a demo link
 * makes, and removing them. Nobody can share an account with a contact any
 * more, so there is no share or unshare to test.
 *
 * Focus is on the security invariants:
 *   - listSharedCredentialsWithMe never exposes the password column
 *   - hasCredentialAccess accepts owner OR shared recipient, refuses everyone else
 *   - revokeOrphanedCredentialShares only fires when no devices remain shared
 *   - revokeAllSharesBetweenContacts wipes both directions
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mock query.findFirst / findMany per table ──────────────────────────────
const mockProfilesFindMany = vi.fn();
const mockPlatformCredentialsFindFirst = vi.fn();
const mockPlatformCredentialsFindMany = vi.fn();
const mockApiKeysFindMany = vi.fn();
const mockDeviceSharesFindFirst = vi.fn();
const mockCredentialSharesFindFirst = vi.fn();
const mockCredentialSharesFindMany = vi.fn();
const mockUsersFindFirst = vi.fn();
const mockUsersFindMany = vi.fn().mockResolvedValue([]);

// ── Mock Drizzle insert / delete chains ────────────────────────────────────
const mockInsertValues = vi.fn().mockResolvedValue({});
const mockInsertFn = vi.fn().mockReturnValue({ values: mockInsertValues });
const mockDeleteWhere = vi.fn().mockResolvedValue({ rowCount: 0 });
const mockDeleteFn = vi.fn().mockReturnValue({ where: mockDeleteWhere });

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			profiles: { findMany: (...a: unknown[]) => mockProfilesFindMany(...a) },
			platform_credentials: {
				findFirst: (...a: unknown[]) => mockPlatformCredentialsFindFirst(...a),
				findMany: (...a: unknown[]) => mockPlatformCredentialsFindMany(...a)
			},
			api_keys: { findMany: (...a: unknown[]) => mockApiKeysFindMany(...a) },
			device_shares: {
				findFirst: (...a: unknown[]) => mockDeviceSharesFindFirst(...a)
			},
			credential_shares: {
				findFirst: (...a: unknown[]) => mockCredentialSharesFindFirst(...a),
				findMany: (...a: unknown[]) => mockCredentialSharesFindMany(...a)
			},
			users: {
				findFirst: (...a: unknown[]) => mockUsersFindFirst(...a),
				findMany: (...a: unknown[]) => mockUsersFindMany(...a)
			}
		},
		insert: (...a: unknown[]) => mockInsertFn(...a),
		delete: (...a: unknown[]) => mockDeleteFn(...a)
	}
}));

const mockEndDeviceTurn = vi.fn();
vi.mock('#lib/server/tunnel-control.ts', () => ({
	endDeviceTurn: (...a: unknown[]) => mockEndDeviceTurn(...a)
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((col: unknown, val: unknown) => ({ kind: 'eq', col, val })),
	and: vi.fn((...args: unknown[]) => ({ kind: 'and', args })),
	or: vi.fn((...args: unknown[]) => ({ kind: 'or', args })),
	inArray: vi.fn((col: unknown, vals: unknown[]) => ({ kind: 'in', col, vals })),
	desc: vi.fn((col: unknown) => ({ kind: 'desc', col }))
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	api_keys: { id: 'api_keys.id', user_id: 'api_keys.user_id' },
	credential_shares: {
		id: 'credential_shares.id',
		platform_credential_id: 'credential_shares.platform_credential_id',
		shared_with: 'credential_shares.shared_with',
		date_created: 'credential_shares.date_created'
	},
	device_shares: {
		api_key_id: 'device_shares.api_key_id',
		shared_with: 'device_shares.shared_with'
	},
	platform_credentials: {
		id: 'platform_credentials.id',
		user_id: 'platform_credentials.user_id'
	},
	profiles: { id: 'profiles.id', user_id: 'profiles.user_id' },
	users: { id: 'users.id' }
}));

import {
	hasCredentialAccess,
	listSharedCredentialsWithMe,
	revokeAllSharesBetweenContacts,
	revokeOrphanedCredentialShares
} from '../credential-shares';

// ── Helpers ────────────────────────────────────────────────────────────────
const OWNER = 'user-owner';
const CONTACT = 'user-contact';
const STRANGER = 'user-stranger';
const CRED_ID = 42;

beforeEach(() => {
	vi.clearAllMocks();
	mockDeleteWhere.mockResolvedValue({ rowCount: 0 });
	mockInsertValues.mockResolvedValue({});
});

// ── hasCredentialAccess ────────────────────────────────────────────────────
describe('hasCredentialAccess', () => {
	it('accepts the owner', async () => {
		mockPlatformCredentialsFindFirst.mockResolvedValue({ id: CRED_ID });

		expect(await hasCredentialAccess(CRED_ID, OWNER)).toBe(true);
		expect(mockCredentialSharesFindFirst).not.toHaveBeenCalled();
	});

	it('accepts a recipient who has a share row', async () => {
		// Non-owner lookup misses (the query filters by user_id = CONTACT),
		// so the second check falls through to credential_shares.
		mockPlatformCredentialsFindFirst.mockResolvedValue(null);
		mockCredentialSharesFindFirst.mockResolvedValue({ id: 7 });

		expect(await hasCredentialAccess(CRED_ID, CONTACT)).toBe(true);
	});

	it('rejects a stranger who is neither owner nor recipient', async () => {
		mockPlatformCredentialsFindFirst.mockResolvedValue(null);
		mockCredentialSharesFindFirst.mockResolvedValue(null);

		expect(await hasCredentialAccess(CRED_ID, STRANGER)).toBe(false);
	});
});

// ── listSharedCredentialsWithMe — secret-leak guard ────────────────────────
describe('listSharedCredentialsWithMe', () => {
	it('never reads password / api_token / security_answer columns', async () => {
		mockCredentialSharesFindMany.mockResolvedValue([]);

		await listSharedCredentialsWithMe(CONTACT);

		expect(mockCredentialSharesFindMany).toHaveBeenCalledTimes(1);
		const call = mockCredentialSharesFindMany.mock.calls[0][0];
		const pcCols = call.with.platform_credential.columns;
		expect(pcCols.password).toBeUndefined();
		expect(pcCols.api_token).toBeUndefined();
		expect(pcCols.security_answer).toBeUndefined();
		// Only safe fields requested:
		expect(Object.keys(pcCols).sort()).toEqual(['id', 'platform_id', 'user_id', 'username'].sort());
	});

	it('includes only safe fields in the returned shape', async () => {
		mockCredentialSharesFindMany.mockResolvedValue([
			{
				id: 1,
				date_created: new Date(0),
				platform_credential: {
					id: CRED_ID,
					username: 'alice@site',
					platform_id: 5,
					user_id: OWNER,
					job_platform: { id: 5, name: 'Acme' }
				}
			}
		]);
		mockUsersFindMany.mockResolvedValueOnce([
			{ id: OWNER, name: 'Alice', email: 'alice@example.com' }
		]);

		const result = await listSharedCredentialsWithMe(CONTACT);

		expect(result).toHaveLength(1);
		const pc = result[0].platform_credential;
		expect(pc).not.toHaveProperty('password');
		expect(pc).not.toHaveProperty('api_token');
		expect(pc).not.toHaveProperty('security_answer');
		expect(pc.username).toBe('alice@site');
		expect(pc.platform_id).toBe(5);
		expect(pc.owner_user_id).toBe(OWNER);
	});
});

// ── revokeOrphanedCredentialShares — only fires when devices are gone ──────
describe('revokeOrphanedCredentialShares', () => {
	it('does nothing when at least one device of the owner remains shared', async () => {
		// ownedApiKeyIds() now queries api_keys directly by user_id.
		mockApiKeysFindMany.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
		mockDeviceSharesFindFirst.mockResolvedValueOnce({ id: 1 }); // still shared

		const removed = await revokeOrphanedCredentialShares(OWNER, CONTACT);

		expect(removed).toBe(0);
		expect(mockDeleteFn).not.toHaveBeenCalled();
	});

	it('revokes credential shares when no owner devices are left shared', async () => {
		mockApiKeysFindMany.mockResolvedValueOnce([{ id: 1 }]);
		mockDeviceSharesFindFirst.mockResolvedValueOnce(null);
		mockPlatformCredentialsFindMany.mockResolvedValueOnce([{ id: CRED_ID }, { id: CRED_ID + 1 }]);
		mockDeleteWhere.mockResolvedValue({ rowCount: 2 });

		const removed = await revokeOrphanedCredentialShares(OWNER, CONTACT);

		expect(removed).toBe(2);
		expect(mockDeleteFn).toHaveBeenCalledTimes(1);
	});
});

// ── Cascade error handling ─────────────────────────────────────────────────
describe('revokeOrphanedCredentialShares — error propagation', () => {
	it('propagates errors so the caller can retry', async () => {
		mockApiKeysFindMany.mockResolvedValueOnce([{ id: 1 }]);
		mockDeviceSharesFindFirst.mockResolvedValueOnce(null);
		mockPlatformCredentialsFindMany.mockResolvedValueOnce([{ id: CRED_ID }]);
		mockDeleteWhere.mockRejectedValueOnce(new Error('DB down'));

		await expect(revokeOrphanedCredentialShares(OWNER, CONTACT)).rejects.toThrow('DB down');
	});
});

// ── revokeAllSharesBetweenContacts ─────────────────────────────────────────
describe('revokeAllSharesBetweenContacts', () => {
	it('deletes shares in both directions, and closes what was open on the devices', async () => {
		mockDeleteWhere.mockImplementation(({ args }: { args: { vals: number[] }[] }) =>
			Object.assign(Promise.resolve({ rowCount: 1 }), {
				returning: async () => [{ apiKeyId: args[0].vals[0] }]
			})
		);
		// ownedApiKeyIds for userA and userB run in parallel (direct
		// api_keys.findMany by user_id).
		mockApiKeysFindMany
			.mockResolvedValueOnce([{ id: 11 }]) // userA keys
			.mockResolvedValueOnce([{ id: 22 }]); // userB keys

		// revokeAllCredentialSharesBetween(A, B): ownedCredentialIds queries
		// platform_credentials directly by user_id
		mockPlatformCredentialsFindMany.mockResolvedValueOnce([{ id: CRED_ID }]);
		// revokeAllCredentialSharesBetween(B, A):
		mockPlatformCredentialsFindMany.mockResolvedValueOnce([{ id: CRED_ID + 1 }]);

		await revokeAllSharesBetweenContacts(OWNER, CONTACT);

		// 2 device-share deletes (A→B, B→A) + 2 credential-share deletes
		expect(mockDeleteFn).toHaveBeenCalledTimes(4);
		expect(mockEndDeviceTurn.mock.calls).toEqual([
			[11, CONTACT],
			[22, OWNER]
		]);
	});
});
