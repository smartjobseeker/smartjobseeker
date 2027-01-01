/** What the account holder decides on Terms & Privacy is theirs alone, and for their account. */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { users } from '#lib/server/db/schema.ts';

const { set, where, give, withdraw } = vi.hoisted(() => {
	const where = vi.fn(async (_condition?: unknown) => {});
	return {
		where,
		set: vi.fn((_values: { analytics_consented_at: Date | null }) => ({ where })),
		give: vi.fn(),
		withdraw: vi.fn()
	};
});

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { update: () => ({ set }) } }));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	giveSpecialCategoriesConsent: give,
	specialCategoriesStatus: vi.fn(),
	withdrawSpecialCategoriesConsent: withdraw
}));

import { actions } from '../+page.server';

type ActionEvent = Parameters<typeof actions.analytics>[0];

function submit(
	on: boolean,
	adminUser: { id: string } | null = null,
	action: keyof typeof actions = 'analytics'
) {
	const body = new FormData();
	if (on) body.set('enabled', 'on');
	const url = new URL(`http://localhost/settings/legal?/${action}`);
	return actions[action]({
		request: new Request(url, { method: 'POST', body }),
		url,
		locals: { user: { id: 'u1', is_approved: true }, adminUser }
	} as unknown as ActionEvent);
}

beforeEach(() => vi.clearAllMocks());

describe('linking the page statistics', () => {
	it('keeps when it was turned on, and nothing once it is off', async () => {
		await submit(true);
		expect(set).toHaveBeenLastCalledWith({ analytics_consented_at: expect.any(Date) });
		await submit(false);
		expect(set).toHaveBeenLastCalledWith({ analytics_consented_at: null });
		expect(where).toHaveBeenLastCalledWith(eq(users.id, 'u1'));
	});

	it('is refused to an admin who has the account open', async () => {
		expect(await submit(true, { id: 'admin' })).toMatchObject({ status: 403 });
		expect(set).not.toHaveBeenCalled();
	});
});

describe('the consent for sensitive details', () => {
	it('is given and taken back for the own account', async () => {
		await submit(true, null, 'giveSpecialCategories');
		expect(give).toHaveBeenCalledExactlyOnceWith('u1');
		await submit(true, null, 'withdrawSpecialCategories');
		expect(withdraw).toHaveBeenCalledExactlyOnceWith('u1');
	});

	it('is neither for an admin who has the account open', async () => {
		for (const action of ['giveSpecialCategories', 'withdrawSpecialCategories'] as const) {
			expect(await submit(true, { id: 'admin' }, action)).toMatchObject({ status: 403 });
		}
		expect(give).not.toHaveBeenCalled();
		expect(withdraw).not.toHaveBeenCalled();
	});
});
