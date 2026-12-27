import { describe, expect, it } from 'vitest';
import {
	accountBlock,
	adminActions,
	adminLoad,
	requireAuth,
	redirectIfAuthenticated
} from '../guards';
import type { Redirect, RequestEvent } from '@sveltejs/kit';

function createMockEvent(
	user: Partial<NonNullable<App.Locals['user']>> | null = null,
	pathname = '/home',
	search = ''
): RequestEvent {
	return {
		locals: { user, session: null },
		url: { pathname, search } as URL
	} as unknown as RequestEvent;
}

describe('requireAuth', () => {
	it('returns user when authenticated', () => {
		const user = { id: 'user-1', name: 'Test', is_approved: true };
		const result = requireAuth(createMockEvent(user));
		expect(result).toBe(user);
	});

	it('redirects to login when not authenticated', () => {
		expect(() => requireAuth(createMockEvent(null, '/home'))).toThrow();

		try {
			requireAuth(createMockEvent(null, '/home'));
		} catch (e) {
			const redirect = e as Redirect;
			expect(redirect.status).toBe(302);
			expect(redirect.location).toBe('/login?redirect=%2Fhome');
		}
	});

	it('preserves search params in redirect', () => {
		expect.assertions(2);
		try {
			requireAuth(createMockEvent(null, '/jobs', '?page=2'));
		} catch (e) {
			const redirect = e as Redirect;
			expect(redirect.status).toBe(302);
			expect(redirect.location).toBe('/login?redirect=%2Fjobs%3Fpage%3D2');
		}
	});

	it('sends a suspended account to /suspended', () => {
		const user = { id: 'user-1', is_approved: true, suspended_at: new Date('2026-11-13') };
		expect.assertions(2);
		try {
			requireAuth(createMockEvent(user));
		} catch (e) {
			const redirect = e as Redirect;
			expect(redirect.status).toBe(302);
			expect(redirect.location).toBe('/suspended');
		}
	});
});

describe('adminLoad and adminActions', () => {
	const admin = { id: 'admin-1', is_approved: true, is_admin: true };
	const member = { id: 'user-1', is_approved: true, is_admin: false };

	function refusal(run: () => unknown): Redirect | null {
		try {
			run();
		} catch (e) {
			return e as Redirect;
		}
		return null;
	}

	it('runs the load for an admin and hands back what it returns', () => {
		const load = adminLoad((event: RequestEvent) => ({ path: event.url.pathname }));
		expect(load(createMockEvent(admin, '/admin/users'))).toEqual({ path: '/admin/users' });
	});

	it('sends a non-admin home without running the load', () => {
		let ran = false;
		const load = adminLoad(() => {
			ran = true;
		});
		expect(refusal(() => load(createMockEvent(member, '/admin/users')))?.location).toBe('/home');
		expect(ran).toBe(false);
	});

	it('sends a signed-out visitor to the login page', () => {
		const load = adminLoad(() => ({}));
		expect(refusal(() => load(createMockEvent(null, '/admin/users')))?.location).toBe(
			'/login?redirect=%2Fadmin%2Fusers'
		);
	});

	it('guards every action and keeps their names and results', async () => {
		const ran: string[] = [];
		const actions = adminActions({
			approve: async (_event: RequestEvent) => {
				ran.push('approve');
				return { approved: true };
			},
			remove: async (_event: RequestEvent) => {
				ran.push('remove');
			}
		});
		expect(Object.keys(actions)).toEqual(['approve', 'remove']);

		for (const action of Object.values(actions)) {
			expect(refusal(() => action(createMockEvent(member)))?.location).toBe('/home');
		}
		expect(ran).toEqual([]);

		expect(await actions.approve(createMockEvent(admin))).toEqual({ approved: true });
		expect(ran).toEqual(['approve']);
	});

	it('lets an admin through while they act as another account', () => {
		const event = createMockEvent(member);
		(event.locals as { adminUser: unknown }).adminUser = admin;
		const load = adminLoad(() => 'ok');
		expect(load(event)).toBe('ok');
	});
});

describe('redirectIfAuthenticated', () => {
	it('does nothing when not authenticated', () => {
		expect(() => redirectIfAuthenticated(createMockEvent(null))).not.toThrow();
	});

	it('redirects to / by default when authenticated', () => {
		const user = { id: 'user-1' };
		expect.assertions(2);
		try {
			redirectIfAuthenticated(createMockEvent(user));
		} catch (e) {
			const redirect = e as Redirect;
			expect(redirect.status).toBe(302);
			expect(redirect.location).toBe('/');
		}
	});

	it('redirects to custom path when authenticated', () => {
		const user = { id: 'user-1' };
		expect.assertions(2);
		try {
			redirectIfAuthenticated(createMockEvent(user), '/home');
		} catch (e) {
			const redirect = e as Redirect;
			expect(redirect.status).toBe(302);
			expect(redirect.location).toBe('/home');
		}
	});
});

/**
 * One answer for the pages, the API, the form actions and MCP keys. A door
 * with its own copy of these checks is how the others stayed open.
 */
describe('accountBlock', () => {
	const ok = { is_approved: true, deletion_requested_at: null, suspended_at: null };

	it('lets an approved account through', () => {
		expect(accountBlock(ok, false)).toBeNull();
	});

	it('names the page for each reason an account is shut out', () => {
		expect(accountBlock({ ...ok, is_approved: false }, false)?.page).toBe('/signup/pending');
		expect(accountBlock({ ...ok, deletion_requested_at: new Date() }, false)?.page).toBe(
			'/deletion-pending'
		);
		expect(accountBlock({ ...ok, suspended_at: new Date() }, false)?.page).toBe('/suspended');
	});

	it('gives the reason in words for a caller that reads JSON', () => {
		expect(accountBlock({ ...ok, suspended_at: new Date() }, false)?.message).toBe(
			'Account suspended'
		);
	});

	it('reads a missing approval as not approved', () => {
		expect(accountBlock({}, false)?.page).toBe('/signup/pending');
		expect(accountBlock({ is_approved: null }, false)?.page).toBe('/signup/pending');
	});

	it('lets an admin looking at the account keep their view', () => {
		expect(accountBlock({ ...ok, suspended_at: new Date() }, true)).toBeNull();
		expect(accountBlock({ is_approved: false }, true)).toBeNull();
	});

	it('has nothing to say about nobody', () => {
		expect(accountBlock(null, false)).toBeNull();
	});
});
