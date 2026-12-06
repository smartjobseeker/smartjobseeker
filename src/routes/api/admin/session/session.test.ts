/**
 * The answer a reverse proxy gets when it asks whether a visitor is an
 * administrator: 204 lets the request through, anything else stops it.
 */
import { describe, expect, it } from 'vitest';
import { GET } from './+server.ts';

type Event = Parameters<typeof GET>[0];

function ask(locals: Record<string, unknown>): Response {
	return GET({ locals } as unknown as Event) as Response;
}

/** The status SvelteKit's `error()` carries when a handler refuses. */
function refusal(run: () => unknown): number | undefined {
	try {
		run();
	} catch (thrown) {
		return (thrown as { status?: number }).status;
	}
	return undefined;
}

describe('GET /api/admin/session', () => {
	it('answers 204 with no body for an administrator', () => {
		const response = ask({ user: { id: 'u1', is_admin: true }, adminUser: null });
		expect(response.status).toBe(204);
		expect(response.body).toBeNull();
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('answers 204 for an administrator who is viewing another account', () => {
		const response = ask({ user: { id: 'u2', is_admin: false }, adminUser: { is_admin: true } });
		expect(response.status).toBe(204);
	});

	it('refuses any other account with 403', () => {
		expect(refusal(() => ask({ user: { id: 'u2', is_admin: false }, adminUser: null }))).toBe(403);
		expect(refusal(() => ask({ user: { id: 'u3' }, adminUser: null }))).toBe(403);
		expect(refusal(() => ask({ user: { id: 'u4', is_staff: true }, adminUser: null }))).toBe(403);
	});

	it('refuses a request without a session with 401', () => {
		expect(refusal(() => ask({ user: null, adminUser: null }))).toBe(401);
	});
});
