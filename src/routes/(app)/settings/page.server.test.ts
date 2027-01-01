/** Confirming a new address in Settings: by the account it is for, and its owner. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APIError } from 'better-auth/api';

const mocks = vi.hoisted(() => ({
	change: null as { userId: string; newEmail: string } | null,
	verifyEmail: vi.fn()
}));
vi.mock('#lib/server/auth/better-auth.ts', () => ({
	auth: { api: { verifyEmail: mocks.verifyEmail } }
}));
vi.mock('#lib/server/auth/confirm-link.ts', () => ({
	addressToChangeTo: async (token: string | null) => (token ? mocks.change : null)
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { users: { findFirst: async () => ({}) } } }
}));

const { actions, load } = await import('./+page.server.ts');

const alex = { id: 'u1', is_approved: true };

function confirm(locals: Record<string, unknown> = { user: alex }) {
	const form = new FormData();
	form.set('token', 'tok');
	return (actions.confirmEmail as unknown as (e: unknown) => Promise<unknown>)({
		locals,
		url: new URL('http://localhost/settings'),
		request: { formData: async () => form, headers: new Headers({ cookie: 'session' }) }
	});
}
const opened = (query: string) =>
	(load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
		locals: { user: alex },
		url: new URL(`http://localhost/settings${query}`)
	});

beforeEach(() => {
	mocks.change = { userId: 'u1', newEmail: 'new@example.com' };
	mocks.verifyEmail.mockReset().mockResolvedValue({ status: true });
});

describe('a link to confirm a new address', () => {
	it('is offered to the account that asked for it', async () => {
		expect(await opened('?confirm-email=tok')).toMatchObject({
			emailChange: { token: 'tok', newEmail: 'new@example.com' },
			emailChangeFailed: false
		});
		expect(await opened('')).toMatchObject({ emailChange: null, emailChangeFailed: false });
	});

	it('changes the address when it is confirmed', async () => {
		await expect(confirm()).rejects.toMatchObject({ status: 303, location: '/settings' });
		expect(mocks.verifyEmail).toHaveBeenCalledWith(
			expect.objectContaining({ query: { token: 'tok' } })
		);
	});

	it('is worth nothing to another account, or to an admin who looks along', async () => {
		mocks.change = { userId: 'somebody-else', newEmail: 'new@example.com' };
		expect(await opened('?confirm-email=tok')).toMatchObject({
			emailChange: null,
			emailChangeFailed: true
		});
		expect(await confirm()).toMatchObject({ status: 400 });
		mocks.change = { userId: 'u1', newEmail: 'new@example.com' };
		expect(await confirm({ user: alex, adminUser: { id: 'a' } })).toMatchObject({ status: 403 });
		expect(mocks.verifyEmail).not.toHaveBeenCalled();
	});

	it('says so when it is refused after all', async () => {
		mocks.verifyEmail.mockRejectedValue(new APIError('UNAUTHORIZED', { message: 'no' }));
		expect(await confirm()).toMatchObject({ status: 400 });
	});
});
