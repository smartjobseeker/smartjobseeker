/** What the account holder decides on Terms & Privacy is theirs alone, and for their account. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const withdraw = vi.hoisted(() => vi.fn());

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	specialCategoriesStatus: vi.fn(),
	withdrawSpecialCategoriesConsent: withdraw
}));

import { actions } from '../+page.server';

type ActionEvent = Parameters<typeof actions.withdrawSpecialCategories>[0];

const submit = (action: keyof typeof actions, adminUser: { id: string } | null = null) =>
	actions[action]({
		locals: { user: { id: 'u1', is_approved: true }, adminUser }
	} as unknown as ActionEvent);

beforeEach(() => vi.clearAllMocks());

describe('taking back the consent for sensitive details', () => {
	it('is for the own account', async () => {
		await submit('withdrawSpecialCategories');
		expect(withdraw).toHaveBeenCalledExactlyOnceWith('u1');
	});

	it('is not for an admin who has the account open', async () => {
		expect(await submit('withdrawSpecialCategories', { id: 'admin' })).toMatchObject({
			status: 403
		});
		expect(withdraw).not.toHaveBeenCalled();
	});
});
