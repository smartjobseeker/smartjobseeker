/** Opening an address signs nobody out; the button does (SEC-039). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const signOut = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/auth/better-auth.ts', () => ({ auth: { api: { signOut } } }));

const { actions, load } = await import('../+page.server');

const event = (session: object | null) => ({
	locals: { session },
	request: new Request('http://x/')
});
const open = async (session: object | null) => load(event(session) as never);
const press = async (session: object | null) => actions.default(event(session) as never);

describe('/logout', () => {
	beforeEach(() => signOut.mockReset());

	it('keeps the session when it is only opened', async () => {
		await open({ userId: 'alex' });
		expect(signOut).not.toHaveBeenCalled();
	});

	it('has nothing to ask somebody who is signed out', async () => {
		await expect(open(null)).rejects.toMatchObject({ status: 302, location: '/' });
	});

	it('signs out on the button and goes to the front page', async () => {
		await expect(press({ userId: 'alex' })).rejects.toMatchObject({ status: 303, location: '/' });
		expect(signOut).toHaveBeenCalledOnce();
	});
});
