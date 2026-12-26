/**
 * An approved account hears that it can sign in, and one that still has to
 * confirm its address gets a link that works before it is told to use it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ sendEmail: vi.fn(), sendVerificationEmail: vi.fn() }));

vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('#lib/server/auth/better-auth.ts', () => ({
	auth: { api: { sendVerificationEmail: mocks.sendVerificationEmail } }
}));

import { announceApproval } from '../approve.ts';

const user = {
	id: 'u1',
	email: 'alex.morgan@example.com',
	emailVerified: true,
	suspended_at: null,
	deletion_requested_at: null
};

beforeEach(() => vi.resetAllMocks());

describe('announceApproval', () => {
	it('sends the activation mail alone when the address is confirmed', async () => {
		expect(await announceApproval(user)).toBe(true);
		expect(mocks.sendEmail).toHaveBeenCalledOnce();
		expect(mocks.sendEmail.mock.calls[0][0]).toMatchObject({ to: user.email, type: 'activation' });
		expect(mocks.sendVerificationEmail).not.toHaveBeenCalled();
	});

	it('sends a new confirmation link first when it is not', async () => {
		await announceApproval({ ...user, emailVerified: false });
		expect(mocks.sendVerificationEmail).toHaveBeenCalledWith(
			expect.objectContaining({
				body: { email: user.email, callbackURL: '/login?verified=1' }
			})
		);
		expect(mocks.sendVerificationEmail.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.sendEmail.mock.invocationCallOrder[0]
		);
	});

	it('does not speak of a link that could not be sent', async () => {
		mocks.sendVerificationEmail.mockRejectedValue(new Error('mail is down'));
		await expect(announceApproval({ ...user, emailVerified: false })).rejects.toThrow();
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it('says nothing to an account that still cannot be used', async () => {
		expect(await announceApproval({ ...user, suspended_at: new Date() })).toBe(false);
		expect(await announceApproval({ ...user, deletion_requested_at: new Date() })).toBe(false);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});
});
