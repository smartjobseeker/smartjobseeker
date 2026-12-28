/**
 * The sign-in page's load: what it tells someone about how they arrived.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => false }));
vi.mock('#lib/server/support/address.ts', () => ({ supportAddress: () => null }));

import { load } from '../+page.server';

type LoadEvent = Parameters<typeof load>[0];

function loadAt(query: string) {
	const event = {
		url: new URL(`http://localhost/login${query}`),
		locals: {}
	} as unknown as LoadEvent;
	return load(event) as Promise<{ invited: boolean; verified: boolean; deleted: boolean }>;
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
		expect((await loadAt('?deleted')).deleted).toBe(true);
	});
});
