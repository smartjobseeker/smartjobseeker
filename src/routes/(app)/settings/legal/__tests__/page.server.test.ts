/** Linking the page statistics to an account is that person's own choice. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { set } = vi.hoisted(() => ({
	set: vi.fn((_values: { analytics_consented_at: Date | null }) => ({ where: async () => {} }))
}));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { update: () => ({ set }) } }));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	giveSpecialCategoriesConsent: vi.fn(),
	specialCategoriesStatus: vi.fn(),
	withdrawSpecialCategoriesConsent: vi.fn()
}));

import { actions } from '../+page.server';

type ActionEvent = Parameters<typeof actions.analytics>[0];

function submit(on: boolean, adminUser: { id: string } | null = null) {
	const body = new FormData();
	if (on) body.set('enabled', 'on');
	const url = new URL('http://localhost/settings/legal?/analytics');
	return actions.analytics({
		request: new Request(url, { method: 'POST', body }),
		url,
		locals: { user: { id: 'u1', is_approved: true }, adminUser }
	} as unknown as ActionEvent);
}

beforeEach(() => set.mockClear());

describe('linking the page statistics', () => {
	it('keeps when it was turned on, and nothing once it is off', async () => {
		await submit(true);
		expect(set).toHaveBeenLastCalledWith({ analytics_consented_at: expect.any(Date) });
		await submit(false);
		expect(set).toHaveBeenLastCalledWith({ analytics_consented_at: null });
	});

	it('is refused to an admin who has the account open', async () => {
		expect(await submit(true, { id: 'admin' })).toMatchObject({ status: 403 });
		expect(set).not.toHaveBeenCalled();
	});
});
