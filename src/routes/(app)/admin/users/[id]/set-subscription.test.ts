/**
 * An admin setting a plan replaces what the account has, a subscription it
 * pays for included, and that one is ended at the payment provider before the
 * override is written: cancelled here and nowhere else, it went on billing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	cancelSubscriptionsForAccount: vi.fn(),
	cancelActiveSubscriptions: vi.fn(),
	insertAdminGrant: vi.fn(),
	order: [] as string[]
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {},
	queryRaw: vi.fn(),
	sql: vi.fn(),
	sqlJoin: vi.fn()
}));
vi.mock('#lib/server/db/schema.ts', () => ({
	accounts: {},
	credit_balances: {},
	profiles: {},
	sessions: {},
	usage_counters: {},
	users: {},
	verifications: {}
}));
vi.mock('drizzle-orm', () => ({ and: vi.fn(), count: vi.fn(), eq: vi.fn(), gt: vi.fn() }));
vi.mock('#lib/server/account/delete.ts', () => ({
	cancelAccountDeletion: vi.fn(),
	requestAccountDeletion: vi.fn(),
	SubscriptionCancelError: class extends Error {}
}));
vi.mock('#lib/server/account/approve.ts', () => ({ announceApproval: vi.fn() }));
vi.mock('#lib/server/account/suspend.ts', () => ({
	suspendAccount: vi.fn(),
	unsuspendAccount: vi.fn()
}));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('#lib/tools/get-env.ts', () => ({ getEnv: vi.fn() }));
vi.mock('#lib/server/billing/subscription.ts', () => ({
	cancelSubscriptionsForAccount: mocks.cancelSubscriptionsForAccount,
	getActiveSubscription: vi.fn()
}));
vi.mock('#lib/server/uploads/usage.ts', () => ({ accountStoredBytes: vi.fn() }));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: vi.fn(),
	getRecentTransactions: vi.fn()
}));
vi.mock('#lib/server/billing/plans.ts', () => ({
	PLAN_LIMITS: { explorer: {}, seeker: {}, hunter: {}, contractor: {} }
}));
vi.mock('#lib/server/auth/invite-grants.ts', () => ({
	addMonths: (from: Date, months: number) => new Date(from.getTime() + months * 30 * 86400000),
	cancelActiveSubscriptions: mocks.cancelActiveSubscriptions,
	insertAdminGrant: mocks.insertAdminGrant
}));

import { actions } from './+page.server.ts';

type ActionEvent = Parameters<typeof actions.set_subscription>[0];

function event(fields: Record<string, string>, admin = true): ActionEvent {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return {
		request: new Request('http://localhost/admin/users/user-1?/set_subscription', {
			method: 'POST',
			body
		}),
		locals: { user: { id: 'admin-1', is_admin: admin } },
		params: { id: 'user-1' }
	} as unknown as ActionEvent;
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.order.length = 0;
	mocks.cancelSubscriptionsForAccount.mockImplementation(async () => {
		mocks.order.push('provider');
		return { canceled: 1 };
	});
	mocks.cancelActiveSubscriptions.mockImplementation(async () => void mocks.order.push('rows'));
	mocks.insertAdminGrant.mockImplementation(async () => void mocks.order.push('grant'));
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('set_subscription', () => {
	it('ends the paid subscription at the provider before it grants a plan', async () => {
		const result = await actions.set_subscription(event({ plan: 'hunter' }));
		expect(result).toEqual({ success: true });
		expect(mocks.cancelSubscriptionsForAccount).toHaveBeenCalledWith('user-1');
		expect(mocks.order).toEqual(['provider', 'rows', 'grant']);
		expect(mocks.insertAdminGrant.mock.calls[0].slice(0, 2)).toEqual(['user-1', 'hunter']);
	});

	it('ends it too when the account is put back on the free plan', async () => {
		await actions.set_subscription(event({ plan: 'explorer' }));
		expect(mocks.order).toEqual(['provider', 'rows']);
		expect(mocks.insertAdminGrant).not.toHaveBeenCalled();
	});

	it('changes nothing when the provider cannot be reached', async () => {
		mocks.cancelSubscriptionsForAccount.mockRejectedValue(new Error('connection refused'));
		const result = await actions.set_subscription(event({ plan: 'hunter' }));
		expect(result).toMatchObject({ status: 503 });
		expect(mocks.cancelActiveSubscriptions).not.toHaveBeenCalled();
		expect(mocks.insertAdminGrant).not.toHaveBeenCalled();
	});

	it('is for admins only, and asks the provider nothing otherwise', async () => {
		const result = await actions.set_subscription(event({ plan: 'hunter' }, false));
		expect(result).toMatchObject({ status: 403 });
		expect(mocks.cancelSubscriptionsForAccount).not.toHaveBeenCalled();
	});

	it('refuses a plan that does not exist before it ends anything', async () => {
		const result = await actions.set_subscription(event({ plan: 'gold' }));
		expect(result).toMatchObject({ status: 400 });
		expect(mocks.cancelSubscriptionsForAccount).not.toHaveBeenCalled();
	});
});
