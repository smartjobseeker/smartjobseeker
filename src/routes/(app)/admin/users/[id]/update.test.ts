/**
 * Saving an account tells its owner of an approval when that save is the one
 * that approved it, and never on any other save. One that takes the approval
 * away ends what the account has open.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ADDRESS = vi.hoisted(() => 'alex.morgan@example.com');
const mocks = vi.hoisted(() => ({
	announceApproval: vi.fn(),
	revokeAccess: vi.fn(),
	/** The row before the save, or none. */
	before: [] as { is_approved: boolean }[]
}));

vi.mock('#lib/server/db/index.ts', () => {
	const tx = {
		select: () => ({
			from: () => ({
				where: () => ({ for: async () => mocks.before.map((row) => ({ email: ADDRESS, ...row })) })
			})
		}),
		update: () => ({
			set: (values: object) => ({
				where: () => ({ returning: async () => [{ id: 'user-1', ...values }] })
			})
		}),
		delete: () => ({ where: async () => undefined })
	};
	return {
		dbDirect: { transaction: (run: (t: typeof tx) => unknown) => run(tx) },
		queryRaw: vi.fn(),
		sql: vi.fn(),
		sqlJoin: vi.fn()
	};
});
vi.mock('#lib/server/account/approve.ts', () => ({ announceApproval: mocks.announceApproval }));
vi.mock('#lib/server/account/delete.ts', () => ({
	accountRef: vi.fn(),
	cancelAccountDeletion: vi.fn(),
	requestAccountDeletion: vi.fn(),
	revokeAccess: mocks.revokeAccess,
	SubscriptionCancelError: class extends Error {}
}));
vi.mock('#lib/server/account/suspend.ts', () => ({
	suspendAccount: vi.fn(),
	unsuspendAccount: vi.fn()
}));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('#lib/server/billing/subscription.ts', () => ({
	cancelSubscriptionsForAccount: vi.fn(),
	getActiveSubscription: vi.fn()
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: vi.fn(),
	getRecentTransactions: vi.fn()
}));
vi.mock('#lib/server/uploads/usage.ts', () => ({ accountStoredBytes: vi.fn() }));

import { actions } from './+page.server.ts';

type ActionEvent = Parameters<typeof actions.update>[0];

function save(fields: Record<string, string>, admin = true) {
	const body = new FormData();
	for (const [name, value] of Object.entries({ email: ADDRESS, ...fields })) {
		body.set(name, value);
	}
	return actions.update({
		request: new Request('http://localhost/admin/users/user-1?/update', { method: 'POST', body }),
		locals: { user: { id: 'admin-1', is_admin: admin } },
		params: { id: 'user-1' }
	} as unknown as ActionEvent);
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.before = [{ is_approved: false }];
	mocks.announceApproval.mockResolvedValue(true);
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('update', () => {
	it('sends the mail when the save approves the account, to the address it saved', async () => {
		const result = await save({ is_approved: 'on', email: ' new@example.com ' });
		expect(result).toMatchObject({ success: true, message: expect.stringContaining('activation') });
		expect(mocks.announceApproval).toHaveBeenCalledOnce();
		expect(mocks.announceApproval.mock.calls[0][0]).toMatchObject({ email: 'new@example.com' });
	});

	it('sends nothing for an account that was approved before', async () => {
		mocks.before = [{ is_approved: true }];
		expect(await save({ is_approved: 'on' })).toEqual({ success: true });
		expect(mocks.announceApproval).not.toHaveBeenCalled();
	});

	it('sends nothing when the account stays or becomes unapproved', async () => {
		await save({});
		mocks.before = [{ is_approved: true }];
		await save({});
		expect(mocks.announceApproval).not.toHaveBeenCalled();
	});

	it('keeps the approval and says so when the mail fails', async () => {
		mocks.announceApproval.mockRejectedValue(new Error('mail is down'));
		expect(await save({ is_approved: 'on' })).toMatchObject({
			success: true,
			warning: expect.stringContaining('could not be sent')
		});
	});

	it('ends the access of an account it unapproves, and of no other', async () => {
		await save({});
		mocks.before = [{ is_approved: true }];
		await save({ is_approved: 'on' });
		expect(mocks.revokeAccess).not.toHaveBeenCalled();

		expect(await save({})).toMatchObject({
			success: true,
			message: expect.stringContaining('signed out')
		});
		expect(mocks.revokeAccess).toHaveBeenCalledExactlyOnceWith('user-1', expect.any(Date));
	});

	it('says so when that could not all be ended', async () => {
		mocks.before = [{ is_approved: true }];
		mocks.revokeAccess.mockRejectedValueOnce(new Error('the database is away'));
		expect(await save({})).toMatchObject({
			success: true,
			warning: expect.stringContaining('could be ended')
		});
	});

	it('is for admins, and for an account that exists', async () => {
		expect(await save({ is_approved: 'on' }, false)).toMatchObject({ status: 403 });
		mocks.before = [];
		expect(await save({ is_approved: 'on' })).toMatchObject({ status: 404 });
		expect(mocks.announceApproval).not.toHaveBeenCalled();
	});
});
