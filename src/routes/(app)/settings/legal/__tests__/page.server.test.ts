/** What the account holder decides on Terms & Privacy is theirs alone, and for their account. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { give, withdraw } = vi.hoisted(() => ({ give: vi.fn(), withdraw: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	giveSpecialCategoriesConsent: give,
	specialCategoriesStatus: vi.fn(),
	withdrawSpecialCategoriesConsent: withdraw
}));

import { actions } from '../+page.server';

type ActionEvent = Parameters<typeof actions.giveSpecialCategories>[0];

const submit = (action: keyof typeof actions, adminUser: { id: string } | null = null) =>
	actions[action]({
		locals: { user: { id: 'u1', is_approved: true }, adminUser }
	} as unknown as ActionEvent);

beforeEach(() => vi.clearAllMocks());

describe('the consent for sensitive details', () => {
	it('is given and taken back for the own account', async () => {
		await submit('giveSpecialCategories');
		expect(give).toHaveBeenCalledExactlyOnceWith('u1');
		await submit('withdrawSpecialCategories');
		expect(withdraw).toHaveBeenCalledExactlyOnceWith('u1');
	});

	it('is neither for an admin who has the account open', async () => {
		for (const action of ['giveSpecialCategories', 'withdrawSpecialCategories'] as const) {
			expect(await submit(action, { id: 'admin' })).toMatchObject({ status: 403 });
		}
		expect(give).not.toHaveBeenCalled();
		expect(withdraw).not.toHaveBeenCalled();
	});
});
