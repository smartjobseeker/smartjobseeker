/**
 * The sign-in page's load: what it tells someone about how they arrived.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => false }));
vi.mock('#lib/server/support/address.ts', () => ({ supportAddress: () => null }));
vi.mock('#lib/server/account/delete.ts', () => ({ DELETION_GRACE_DAYS: 30 }));

const mocks = vi.hoisted(() => ({ address: null as string | null }));
vi.mock('#lib/server/auth/confirm-link.ts', () => ({
	addressToConfirm: async (token: string | null) => (token ? mocks.address : null)
}));

import { load } from '../+page.server';

type LoadEvent = Parameters<typeof load>[0];

function loadAt(query: string, user?: { id: string }) {
	const event = {
		url: new URL(`http://localhost/login${query}`),
		locals: { user }
	} as unknown as LoadEvent;
	return load(event) as Promise<{
		invited: boolean;
		confirm: { token: string; email: string } | null;
		confirmFailed: boolean;
		deleted: boolean;
		graceDays: number;
	}>;
}

describe('login load', () => {
	it('says an invite was just taken up', async () => {
		expect((await loadAt('?invited=1')).invited).toBe(true);
	});

	it('says nothing of an invite to someone who came to sign in', async () => {
		const data = await loadAt('');
		expect(data.invited).toBe(false);
		expect(data.confirm).toBeNull();
		expect(data.confirmFailed).toBe(false);
		expect(data.deleted).toBe(false);
	});

	it('asks the account of a confirmation link to sign in, whoever is signed in here', async () => {
		mocks.address = 'alex@example.com';
		const data = await loadAt('?confirm=tok', { id: 'somebody-else' });
		expect(data.confirm).toEqual({ token: 'tok', email: 'alex@example.com' });
	});

	it('says that a link ran out or was used, and lets somebody signed in go on', async () => {
		mocks.address = null;
		expect(await loadAt('?confirm=tok')).toMatchObject({ confirm: null, confirmFailed: true });
		await expect(loadAt('?confirm=tok', { id: 'u1' })).rejects.toMatchObject({ location: '/home' });
	});

	it('says an account was just deleted', async () => {
		const data = await loadAt('?deleted');
		expect(data.deleted).toBe(true);
		// The notice says how long it can still be restored, as /data/delete did.
		expect(data.graceDays).toBe(30);
	});
});
