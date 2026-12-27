/**
 * The link in a password reset mail has to reach the form whoever is signed in
 * in that browser. It used to send a signed-in visitor to the dashboard.
 */
import { describe, expect, it } from 'vitest';
import { load } from '../+page.server';

function open(query: string, user: { id: string } | null) {
	return load({
		locals: { user },
		url: new URL(`http://localhost/reset-password${query}`)
	} as unknown as Parameters<typeof load>[0]);
}

describe('reset-password load', () => {
	it('gives the form its token, signed out or signed in', async () => {
		expect(await open('?token=abc', null)).toEqual({ token: 'abc' });
		expect(await open('?token=abc', { id: 'u1' })).toEqual({ token: 'abc' });
	});

	it('shows a signed-in visitor that the link has expired', async () => {
		expect(await open('?error=INVALID_TOKEN', { id: 'u1' })).toEqual({ token: null });
	});
});
