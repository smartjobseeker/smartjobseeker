/** A demo link never swaps the session of somebody signed in without asking (SEC-039). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	findFirst: vi.fn(),
	provisionDemoUser: vi.fn(),
	resumeDemoUser: vi.fn(),
	establishDemoSession: vi.fn()
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { demo_links: { findFirst: mocks.findFirst } } }
}));
vi.mock('#lib/server/demo/provision.ts', () => ({
	provisionDemoUser: mocks.provisionDemoUser,
	resumeDemoUser: mocks.resumeDemoUser
}));
vi.mock('#lib/server/demo/session.ts', () => ({
	establishDemoSession: mocks.establishDemoSession
}));

const { actions, load } = await import('../+page.server');

const event = (userId: string | null) =>
	({
		params: { token: 'demo-token' },
		locals: {
			session: userId && { userId },
			user: userId && { id: userId, email: `${userId}@example.com` },
			adminUser: null
		}
	}) as never;
const open = async (userId: string | null) => load(event(userId));
const press = async (userId: string | null) => actions.default(event(userId));

const HOME = { status: 303, location: '/home' };

beforeEach(() => {
	vi.clearAllMocks();
	mocks.findFirst.mockResolvedValue({
		status: 'active',
		expires_at: new Date(Date.now() + 60_000),
		demo_user_id: 'demo-user'
	});
	mocks.resumeDemoUser.mockResolvedValue({ userId: 'demo-user' });
});

describe('/demo/[token]', () => {
	it('opens at once for somebody signed out', async () => {
		await expect(open(null)).rejects.toMatchObject(HOME);
		expect(mocks.establishDemoSession).toHaveBeenCalledOnce();
	});

	it('asks somebody signed in to another account, and changes nothing', async () => {
		expect(await open('alex')).toEqual({ signedInAs: 'alex@example.com' });
		expect(mocks.establishDemoSession).not.toHaveBeenCalled();
		expect(mocks.provisionDemoUser).not.toHaveBeenCalled();
	});

	it('opens for them on the button', async () => {
		await expect(press('alex')).rejects.toMatchObject(HOME);
		expect(mocks.establishDemoSession).toHaveBeenCalledOnce();
	});

	it('goes on in the demo for somebody already in it', async () => {
		await expect(open('demo-user')).rejects.toMatchObject(HOME);
		expect(mocks.establishDemoSession).not.toHaveBeenCalled();
	});

	it('opens no dead link, by either way', async () => {
		mocks.findFirst.mockResolvedValue({ status: 'revoked', expires_at: new Date(8.64e15) });
		expect(await open(null)).toEqual({ expired: true });
		expect(await press('alex')).toBeUndefined();
		expect(mocks.establishDemoSession).not.toHaveBeenCalled();
	});
});
