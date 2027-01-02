/**
 * Deleting the account from `/data/delete`: where the person lands after it.
 */
import { describe, expect, it, vi } from 'vitest';

const { requestAccountDeletion } = vi.hoisted(() => ({
	requestAccountDeletion: vi.fn(async (_id: string, _opts: { by: string }) => {})
}));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/account/delete.ts', () => ({
	DELETION_GRACE_DAYS: 30,
	requestAccountDeletion,
	SubscriptionCancelError: class extends Error {}
}));
vi.mock('#lib/server/billing/credits.ts', () => ({ getBalance: vi.fn() }));
vi.mock('#lib/server/billing/plans.ts', () => ({ getExtraUsage: vi.fn() }));
vi.mock('#lib/server/billing/subscription.ts', () => ({ getActiveSubscription: vi.fn() }));
vi.mock('#lib/server/billing/passes.ts', () => ({ passUntil: vi.fn() }));

import { actions } from '../+page.server';

type RequestEvent = Parameters<typeof actions.request>[0];

function submit(confirmEmail: string) {
	const body = new FormData();
	body.set('confirmEmail', confirmEmail);
	const event = {
		request: new Request('http://localhost/data/delete?/request', { method: 'POST', body }),
		locals: { user: { id: 'u1', email: 'alex.morgan@example.com' } }
	} as unknown as RequestEvent;
	return actions.request(event);
}

describe('account delete action', () => {
	it('sends the person, now signed out, to a sign-in page that says so', async () => {
		// The deletion revoked the session, so a page that reads the signed-in
		// user (`/deletion-pending`) would bounce to a bare sign-in form.
		await expect(submit('alex.morgan@example.com')).rejects.toMatchObject({
			status: 303,
			location: '/login?deleted'
		});
		expect(requestAccountDeletion).toHaveBeenCalledWith('u1', { by: 'user' });
	});

	it('deletes nothing when the typed address does not match', async () => {
		requestAccountDeletion.mockClear();
		const result = await submit('someone@example.com');
		expect(result).toMatchObject({ status: 400 });
		expect(requestAccountDeletion).not.toHaveBeenCalled();
	});
});
