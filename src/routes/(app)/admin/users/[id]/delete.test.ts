/** "Delete User" is the whole erasure, and nothing is deleted while a subscription may still charge. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	request: vi.fn(),
	erase: vi.fn(),
	SubscriptionCancelError: class extends Error {}
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { users: { findFirst: async () => ({ id: 'user-1' }) } } },
	queryRaw: vi.fn(),
	sql: vi.fn(),
	sqlJoin: vi.fn()
}));
vi.mock('#lib/server/account/delete.ts', () => ({
	requestAccountDeletion: mocks.request,
	eraseAccount: mocks.erase,
	SubscriptionCancelError: mocks.SubscriptionCancelError
}));
vi.mock('#lib/server/account/approve.ts', () => ({}));
vi.mock('#lib/server/account/suspend.ts', () => ({}));
vi.mock('#lib/server/email/index.ts', () => ({}));
vi.mock('#lib/server/billing/subscription.ts', () => ({}));
vi.mock('#lib/server/billing/credits.ts', () => ({}));
vi.mock('#lib/server/uploads/usage.ts', () => ({}));

import { actions } from './+page.server.ts';

const press = (admin = true) =>
	actions.delete({
		locals: { user: { id: 'admin-1', is_admin: admin } },
		params: { id: 'user-1' }
	} as unknown as Parameters<typeof actions.delete>[0]);

beforeEach(() => vi.clearAllMocks());

it('shuts the account out, then erases it', async () => {
	await expect(press()).rejects.toMatchObject({ status: 302 });
	expect(mocks.request).toHaveBeenCalledWith('user-1', { by: 'admin' });
	expect(mocks.erase).toHaveBeenCalledWith('user-1', { by: 'admin' });
});

it('leaves the account whole when its subscription could not be ended', async () => {
	mocks.request.mockRejectedValueOnce(new mocks.SubscriptionCancelError('Could not cancel'));
	expect(await press()).toMatchObject({ status: 502 });
	expect(mocks.erase).not.toHaveBeenCalled();
});

it('is for admins', async () => {
	expect(await press(false)).toMatchObject({ status: 403 });
	expect(mocks.request).not.toHaveBeenCalled();
});
