/**
 * The sign-in page's load: what it tells someone about how they arrived.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => false }));
vi.mock('#lib/server/support/address.ts', () => ({ supportAddress: () => null }));
vi.mock('#lib/server/account/delete.ts', () => ({ DELETION_GRACE_DAYS: 30 }));

import { load } from '../+page.server';

type LoadEvent = Parameters<typeof load>[0];

function loadAt(query: string) {
	const event = {
		url: new URL(`http://localhost/login${query}`),
		locals: {}
	} as unknown as LoadEvent;
	return load(event) as Promise<{
		invited: boolean;
		verified: boolean;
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
		expect(data.verified).toBe(false);
		expect(data.deleted).toBe(false);
	});

	it('says an account was just deleted', async () => {
		const data = await loadAt('?deleted');
		expect(data.deleted).toBe(true);
		// The notice says how long it can still be restored, as /data/delete did.
		expect(data.graceDays).toBe(30);
	});
});
