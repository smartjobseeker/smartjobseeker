/**
 * An account's public pages follow the account: closed while it is suspended,
 * has an erasure pending, or was never approved, and open again when it is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockUser = vi.fn();
vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { users: { findFirst: () => mockUser() } } }
}));
vi.mock('../../auth/token-validation', () => ({ validateToken: vi.fn() }));

const { publicPagesClosed } = await import('../access-control');

const ACTIVE = { is_approved: true, deletion_requested_at: null, suspended_at: null };

beforeEach(() => {
	mockUser.mockReset();
});

describe('publicPagesClosed', () => {
	it('is open for an account in good standing', async () => {
		mockUser.mockResolvedValue(ACTIVE);
		expect(await publicPagesClosed('user-1')).toBe(false);
	});

	it.each([
		['suspended', { ...ACTIVE, suspended_at: new Date('2026-12-01') }],
		['waiting to be erased', { ...ACTIVE, deletion_requested_at: new Date('2026-12-01') }],
		['not approved', { ...ACTIVE, is_approved: false }]
	])('is closed for an account that is %s', async (_state, user) => {
		mockUser.mockResolvedValue(user);
		expect(await publicPagesClosed('user-1')).toBe(true);
	});

	it('is closed for a profile with no account behind it', async () => {
		mockUser.mockResolvedValue(undefined);
		expect(await publicPagesClosed('user-1')).toBe(true);
		expect(await publicPagesClosed(null)).toBe(true);
	});
});
