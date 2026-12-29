/**
 * An admin's invite, for an address typed with capitals. better-auth stores an
 * address lowercased, so the invite is made under the lowercased one: that is
 * where the account that is there is found, and where sign-in looks for it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	existing: undefined as Record<string, unknown> | undefined,
	lookedUp: [] as unknown[],
	inserted: vi.fn(),
	sendEmail: vi.fn()
}));

// What a row is looked up by, readable without a database.
vi.mock('drizzle-orm', async (original) => ({
	...(await original<typeof import('drizzle-orm')>()),
	eq: (_column: unknown, value: unknown) => ({ eq: value })
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			users: {
				findFirst: async ({ where }: { where: unknown }) => {
					mocks.lookedUp.push(where);
					return mocks.existing;
				}
			}
		},
		delete: () => ({ where: async () => ({ rowCount: 0 }) }),
		insert: () => ({ values: mocks.inserted })
	}
}));
vi.mock('#lib/server/auth/better-auth.ts', () => ({ auth: { api: {} } }));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('#lib/server/auth/account-emails.ts', () => ({ inviteMail: (mail: unknown) => mail }));
vi.mock('#lib/server/auth/invite-grants.ts', () => ({
	applyInviteGrants: vi.fn(),
	parseInviteGrants: async () => ({ grants: {} }),
	DEFAULT_PLAN_MONTHS: 1,
	PLAN_DURATION_MONTHS: [1]
}));
vi.mock('#lib/server/auth/guards.ts', () => ({ adminLoad: (load: unknown) => load }));

import { actions } from '../+page.server';

function invite(email: string) {
	const form = new FormData();
	form.set('email', email);
	return actions.invite({
		locals: { user: { id: 'admin-1', is_admin: true, name: 'Admin' } },
		request: { formData: async () => form }
	} as never);
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.existing = undefined;
	mocks.lookedUp = [];
});

describe('an invite for an address typed with capitals', () => {
	it('finds the account that is there', async () => {
		mocks.existing = { id: 'u0', email: 'alex@acme.io' };
		expect(await invite(' Alex@Acme.io ')).toMatchObject({ status: 400 });
		expect(mocks.lookedUp).toEqual([{ eq: 'alex@acme.io' }]);
		expect(mocks.inserted).not.toHaveBeenCalled();
	});

	it('is made and mailed under the lowercased address', async () => {
		expect(await invite('Alex@Acme.io')).toEqual({ success: true });
		expect(mocks.inserted).toHaveBeenCalledWith(
			expect.objectContaining({ identifier: 'invite:alex@acme.io' })
		);
		expect(mocks.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'alex@acme.io' }));
	});
});
