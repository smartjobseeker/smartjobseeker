/**
 * Making an account from a device invite.
 *
 * An invite is its sender's word that the person holding it may share their
 * device, and in the shared-device model that stands in for an admin's
 * approval. It does not stand in for the rest of the signup gate, and this
 * form is a way to an account that never passes that gate. So it keeps what
 * an invite cannot vouch for: one account per link, a limit on attempts, no
 * disposable addresses, and "registration is closed" still meaning closed
 * unless an admin sent the link.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockInvite = vi.fn();
const mockClaim = vi.fn();
const mockHold = vi.fn();
const mockHash = vi.fn();
const mockTell = vi.fn();
const mockPlace = vi.fn();
const mockAccept = vi.fn();
const mockInviterIsAdmin = vi.fn();
const mockCreate = vi.fn();
const mockMailbox = vi.fn();
const mockOpen = vi.fn();
const mockLimit = vi.fn();
const mockTerms = vi.fn();
const mockHuman = vi.fn();

vi.mock('#lib/server/auth/signup-gate.ts', () => ({
	ADDRESS_TOO_LONG: 'too long',
	addressTooLong: (email: string) => email.length > 254,
	claimMailbox: (...a: unknown[]) => mockMailbox(...a),
	tellMailbox: (...a: unknown[]) => mockTell(...a)
}));
vi.mock('#lib/server/auth/signup-room.ts', () => ({
	SIGNUPS_FULL_MESSAGE: 'full',
	takeSignupPlace: () => mockPlace()
}));
vi.mock('#lib/server/device-shares.ts', () => ({
	getDeviceInvite: () => mockInvite(),
	claimDeviceInvite: () => mockClaim(),
	holdInvite: (...a: unknown[]) => mockHold(...a),
	acceptDeviceInvite: (...a: unknown[]) => mockAccept(...a),
	inviterIsAdmin: () => mockInviterIsAdmin()
}));
vi.mock('#lib/server/auth/invite-account.ts', () => ({
	createOrLinkAccount: (...a: unknown[]) => mockCreate(...a),
	hashPassword: (...a: unknown[]) => mockHash(...a)
}));
vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => mockOpen() }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	inviteSignupRateLimiter: { consumeKey: () => mockLimit() }
}));
vi.mock('#lib/server/auth/turnstile.ts', () => ({
	turnstileConfigured: () => true,
	turnstileSiteKey: () => 'site-key',
	verifyTurnstileToken: (...a: unknown[]) => mockHuman(...a)
}));
vi.mock('#lib/server/legal/record.ts', () => ({
	acceptedTermsField: () => true,
	recordTermsAcceptance: (...a: unknown[]) => mockTerms(...a)
}));
vi.mock('#lib/server/legal/texts.ts', () => ({ termsVersion: () => null }));

const { actions } = await import('../+page.server');

const putBack = vi.fn();

function submit(fields: Record<string, string> = {}, user: { id: string } | null = null) {
	const form = new FormData();
	const values = {
		email: 'alex.morgan@example.com',
		password: 'long-enough-password',
		confirm_password: 'long-enough-password',
		...fields
	};
	for (const [key, value] of Object.entries(values)) form.set(key, value);
	return (actions.default as unknown as (e: unknown) => Promise<unknown>)({
		params: { token: 'tok' },
		locals: { user },
		request: { formData: async () => form },
		getClientAddress: () => '203.0.113.9'
	});
}

/** What an action that ended in `redirect()` rejects with. */
const redirectTo = (location: string) => expect.objectContaining({ status: 302, location });

beforeEach(() => {
	vi.clearAllMocks();
	mockLimit.mockResolvedValue(true);
	mockHuman.mockResolvedValue({ success: true });
	mockOpen.mockReturnValue(true);
	mockInviterIsAdmin.mockResolvedValue(false);
	mockMailbox.mockResolvedValue({ free: true, holder: null });
	mockInvite.mockResolvedValue({ inviterId: 'host', apiKeyId: 3 });
	mockClaim.mockResolvedValue({ inviterId: 'host', apiKeyId: 3, putBack });
	mockCreate.mockResolvedValue({ userId: 'new-user' });
	mockPlace.mockResolvedValue(true);
});

describe('a new account from a device invite', () => {
	it('makes the account, and keeps the invite until the address is confirmed', async () => {
		await expect(submit()).rejects.toEqual(redirectTo('/login?invited=1'));
		// Not approved, and the address was typed here, so its own link confirms it.
		expect(mockCreate).toHaveBeenCalledWith({
			email: 'alex.morgan@example.com',
			password: 'long-enough-password'
		});
		expect(mockHold).toHaveBeenCalledWith(expect.objectContaining({ apiKeyId: 3 }), 'new-user');
		expect(putBack).not.toHaveBeenCalled();
	});

	// The link is taken before the account is made: of several requests racing
	// on one link, the ones that lose the claim make nothing.
	it('makes no account when the link was already taken', async () => {
		mockClaim.mockResolvedValue(null);
		expect(await submit()).toMatchObject({ status: 400 });
		expect(mockCreate).not.toHaveBeenCalled();
	});

	// It mails an address somebody typed, as the sign-up page does.
	it('asks for the same check as the sign-up page', async () => {
		mockHuman.mockResolvedValue({ success: false });
		expect(await submit({ 'cf-turnstile-response': 'from-the-widget' })).toMatchObject({
			status: 400
		});
		expect(mockHuman).toHaveBeenCalledWith('from-the-widget', '203.0.113.9');
		expect(mockMailbox).not.toHaveBeenCalled();
		expect(mockClaim).not.toHaveBeenCalled();
		expect(mockCreate).not.toHaveBeenCalled();
	});

	it('puts the link back when the account could not be made', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockCreate.mockRejectedValue(new Error('value too long for type character varying(255)'));
		expect(await submit()).toEqual(
			expect.objectContaining({
				status: 400,
				data: { error: 'The account could not be made. Please try again.' }
			})
		);
		error.mockRestore();
		expect(putBack).toHaveBeenCalledTimes(1);
		expect(mockHold).not.toHaveBeenCalled();
	});

	it('refuses past the limit before it looks anything up', async () => {
		mockLimit.mockResolvedValue(false);
		expect(await submit()).toMatchObject({ status: 429 });
		expect(mockInvite).not.toHaveBeenCalled();
		expect(mockMailbox).not.toHaveBeenCalled();
	});

	it('refuses a disposable address', async () => {
		expect(await submit({ email: 'someone@mailinator.com' })).toMatchObject({ status: 400 });
		expect(mockClaim).not.toHaveBeenCalled();
	});

	it('never re-keys an account that already exists, and says nothing of it on the page', async () => {
		const holder = { id: 'someone', email: 'a@acme.io' };
		mockMailbox.mockResolvedValue({ free: false, holder });
		await expect(submit({ email: 'alex+two@acme.io' })).rejects.toEqual(
			redirectTo('/login?invited=1')
		);
		expect(mockMailbox).toHaveBeenCalledWith('alex+two@acme.io');
		// As with a new account: the link is used up, and a password was hashed.
		expect(mockClaim).toHaveBeenCalledOnce();
		expect(putBack).not.toHaveBeenCalled();
		expect(mockHash).toHaveBeenCalledOnce();
		expect(mockTell).toHaveBeenCalledWith(holder, 'alex+two@acme.io', { fromInvite: true });
		expect(mockCreate).not.toHaveBeenCalled();
		// Its sender sees an invite that waits, as they do for a new account.
		expect(mockHold).toHaveBeenCalledWith(expect.objectContaining({ apiKeyId: 3 }), null);
	});

	it('refuses an address that is too long before it looks anything up', async () => {
		const email = `${'a'.repeat(300)}@acme.io`;
		expect(await submit({ email })).toMatchObject({ status: 400, data: { error: 'too long' } });
		expect(mockMailbox).not.toHaveBeenCalled();
		expect(mockClaim).not.toHaveBeenCalled();
	});

	it('makes nothing once the sign-ups of the day are used up, and keeps the link', async () => {
		mockPlace.mockResolvedValue(false);
		expect(await submit()).toMatchObject({ status: 429 });
		expect(putBack).toHaveBeenCalledOnce();
		expect(mockCreate).not.toHaveBeenCalled();
	});

	it('makes nothing while the mailbox is being given an account', async () => {
		mockMailbox.mockResolvedValue({ free: false, holder: null });
		expect(await submit()).toMatchObject({ status: 400 });
		expect(mockClaim).not.toHaveBeenCalled();
	});

	it('takes one plain address, not a list of them', async () => {
		expect(await submit({ email: 'alex+, sam@acme.io' })).toMatchObject({ status: 400 });
		expect(mockMailbox).not.toHaveBeenCalled();
	});
});

describe('while registration is closed', () => {
	beforeEach(() => mockOpen.mockReturnValue(false));

	it('makes no account from an invite an ordinary account sent', async () => {
		expect(await submit()).toMatchObject({ status: 403 });
		expect(mockClaim).not.toHaveBeenCalled();
		expect(mockCreate).not.toHaveBeenCalled();
	});

	it('still makes one from an invite an admin sent', async () => {
		mockInviterIsAdmin.mockResolvedValue(true);
		await expect(submit()).rejects.toEqual(redirectTo('/login?invited=1'));
		expect(mockCreate).toHaveBeenCalled();
	});

	it('still lets someone who has an account accept', async () => {
		mockAccept.mockResolvedValue({ success: true });
		await expect(submit({}, { id: 'existing-user' })).rejects.toEqual(
			expect.objectContaining({ status: 303, location: '/jobs/import/devices' })
		);
		expect(mockAccept).toHaveBeenCalledWith('tok', 'existing-user');
		expect(mockCreate).not.toHaveBeenCalled();
	});
});
