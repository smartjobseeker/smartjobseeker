/** Which page a confirmation link opens, and what it is good for. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signJWT } from 'better-auth/crypto';

const SECRET = 'a-secret-for-tests-that-is-long-enough';
const mocks = vi.hoisted(() => ({
	user: null as { id: string; email: string; emailVerified: boolean } | null
}));
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: () => 'a-secret-for-tests-that-is-long-enough'
}));
vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { users: { findFirst: async () => mocks.user } } }
}));

const { addressToChangeTo, addressToConfirm, confirmPath } = await import('../confirm-link.ts');

const claims = { email: 'alex@example.com', userId: 'u1' };
const change = { ...claims, updateTo: 'new@example.com' };

beforeEach(() => {
	mocks.user = { id: 'u1', email: 'alex@example.com', emailVerified: false };
});

describe('confirmPath', () => {
	it('opens the sign-in form, with the page that was wanted', async () => {
		const token = await signJWT(claims, SECRET);
		expect(confirmPath(token, '/login')).toBe(`/login?confirm=${token}`);
		expect(confirmPath(token, '/login?redirect=%2Fjobs')).toBe(
			`/login?confirm=${token}&redirect=%2Fjobs`
		);
	});

	it('never goes where the request for the mail pointed', async () => {
		const token = await signJWT(claims, SECRET);
		for (const target of [
			'/p/somebody',
			'https://example.org/',
			'/x?redirect=//example.org',
			'http://'
		]) {
			expect(confirmPath(token, target)).toBe(`/login?confirm=${token}`);
		}
	});

	it('opens Settings for a change of address', async () => {
		const token = await signJWT(change, SECRET);
		expect(confirmPath(token, '/p/somebody')).toBe(`/settings?confirm-email=${token}`);
	});
});

describe('what a link is good for', () => {
	it('is the address of an account that is not confirmed', async () => {
		const token = await signJWT(claims, SECRET);
		expect(await addressToConfirm(token)).toBe('alex@example.com');
		expect(await addressToChangeTo(token)).toBeNull();
		mocks.user!.emailVerified = true;
		expect(await addressToConfirm(token)).toBeNull();
	});

	it('is a change of address, for the account that asked', async () => {
		const token = await signJWT(change, SECRET);
		expect(await addressToChangeTo(token)).toEqual({ userId: 'u1', newEmail: 'new@example.com' });
		expect(await addressToConfirm(token)).toBeNull();
	});

	it('is nothing when it was made up, ran out, or the address is another by now', async () => {
		expect(await addressToConfirm(null)).toBeNull();
		expect(await addressToConfirm(await signJWT(claims, 'another secret'))).toBeNull();
		expect(await addressToConfirm(await signJWT(claims, SECRET, -10))).toBeNull();
		mocks.user!.email = 'moved@example.com';
		expect(await addressToConfirm(await signJWT(claims, SECRET))).toBeNull();
		expect(await addressToChangeTo(await signJWT(change, SECRET))).toBeNull();
	});
});
