/**
 * The auth instance as it is configured, over an in-memory database: what a
 * request to its endpoints does, which the options alone do not show.
 *
 * Mail is a mock, so a test can hold one back and see whether the answer waits
 * for it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDB } from 'better-auth/adapters/memory';

const mocks = vi.hoisted(() => ({
	store: {} as Record<string, Record<string, unknown>[]>,
	env: {} as Record<string, string>,
	sendEmail: vi.fn(),
	terms: '2026-01-01' as string | null,
	allow: vi.fn(),
	allowTry: vi.fn(),
	allowDomain: vi.fn(),
	allowReset: vi.fn(),
	allowResend: vi.fn(),
	resetRoom: vi.fn(),
	allowChange: vi.fn(),
	allowChanges: vi.fn(),
	allowSecondFactor: vi.fn(),
	resendRoom: vi.fn(),
	/** Mailboxes that counted toward their domain today. */
	counted: new Set<string>(),
	allowMailbox: vi.fn(),
	allowMove: vi.fn(),
	allowSignup: vi.fn(),
	allowOwnDomains: vi.fn(),
	returnDomain: vi.fn(),
	/** Who sent the device invite the last account was made with. */
	inviter: null as string | null,
	inviterIsAdmin: false,
	shareHeldInvite: vi.fn(),
	revokeKeys: vi.fn(),
	dropDevices: vi.fn()
}));

vi.mock('better-auth/adapters/drizzle', async () => {
	const { memoryAdapter } = await import('better-auth/adapters/memory');
	return { drizzleAdapter: () => memoryAdapter(mocks.store as MemoryDB) };
});
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback = '') => mocks.env[key] ?? fallback
}));
vi.mock('#lib/server/db/index.ts', () => {
	const stored = {
		query: {
			// The one lookup of a user is by the id in the session.
			users: { findFirst: async () => mocks.store.users.at(-1) },
			verifications: { findFirst: async () => undefined }
		},
		insert: () => ({ values: async () => undefined })
	};
	return { db: stored, dbDirect: stored };
});
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('#lib/server/contacts.ts', () => ({ claimRequestsFor: async () => undefined }));
vi.mock('#lib/server/device-shares.ts', () => ({
	heldInviteFrom: async () => mocks.inviter,
	inviterIsAdmin: async () => mocks.inviterIsAdmin,
	shareHeldInvite: mocks.shareHeldInvite
}));
vi.mock('#lib/server/account/revoke-keys.ts', () => ({
	revokeKeys: mocks.revokeKeys,
	dropDevices: mocks.dropDevices
}));
vi.mock('#lib/server/legal/texts.ts', () => ({ termsVersion: () => mocks.terms }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	emailChangeRateLimiter: { consumeKey: mocks.allow },
	emailChangeDayRateLimiter: { consumeKey: mocks.allowChange },
	emailChangesRateLimiter: { consumeKey: mocks.allowChanges },
	secondFactorChangeRateLimiter: { consumeKey: mocks.allowSecondFactor },
	passwordTryRateLimiter: { consumeKey: mocks.allowTry },
	signupDomainRateLimiter: { consumeKey: mocks.allowDomain, giveBack: mocks.returnDomain },
	signupDomainMailboxRateLimiter: {
		consumeKey: async (mailbox: string) =>
			!mocks.counted.has(mailbox) && !!mocks.counted.add(mailbox),
		giveBack: async (mailbox: string) => void mocks.counted.delete(mailbox)
	},
	domainMoveRateLimiter: { consumeKey: mocks.allowMove },
	signupMailboxRateLimiter: { consumeKey: mocks.allowMailbox },
	signupOwnDomainsRateLimiter: { consumeKey: mocks.allowOwnDomains },
	SIGNUPS_PER_DAY: 100,
	RESETS_PER_DAY: 100,
	signupsRateLimiter: { consumeKey: mocks.allowSignup },
	confirmResendsRateLimiter: {
		consumeKey: mocks.allowResend,
		giveBack: async () => {},
		hasRoom: mocks.resendRoom
	},
	resetMailsRateLimiter: {
		consumeKey: mocks.allowReset,
		giveBack: async () => {},
		hasRoom: mocks.resetRoom
	},
	signupsHalfwayRateLimiter: { consumeKey: async () => true },
	signupNoticeRateLimiter: { consumeKey: async () => false }
}));
vi.mock('#lib/server/auth/account-at-mailbox.ts', async () => {
	const { mailboxOf } = await import('#lib/server/email/mailbox.ts');
	return {
		accountAtMailbox: async (address: string, except?: string) =>
			mocks.store.users.find(
				(u) => u.id !== except && mailboxOf(u.email as string) === mailboxOf(address)
			) ?? null
	};
});

mocks.env.SJS_AUTH_SECRET = 'a-secret-for-tests-that-is-long-enough';
mocks.env.SJS_APP_URL_HOST = 'http://localhost:5173';
const { auth } = await import('../better-auth');

const PASSWORD = 'correct horse battery';

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
	return auth.handler(
		new Request(`http://localhost:5173/api/auth${path}`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				origin: 'http://localhost:5173',
				...headers
			},
			body: JSON.stringify(body)
		})
	);
}

const signUp = (email: string) =>
	post(
		'/sign-up/email',
		{ email, password: PASSWORD, name: 'Alex Morgan' },
		{ 'x-terms-version': '2026-01-01' }
	);

/** An account with its address confirmed, and the cookie of a session of it. */
async function signedIn(email = 'alex@acme.io'): Promise<string> {
	if (!mocks.store.users.some((u) => u.email === email)) {
		await signUp(email);
		mocks.store.users.find((u) => u.email === email)!.emailVerified = true;
	}
	const res = await post('/sign-in/email', { email, password: PASSWORD });
	expect(res.status).toBe(200);
	return res.headers
		.getSetCookie()
		.map((c) => c.split(';')[0])
		.join('; ');
}

/** Mail goes out after the answer: wait for it, or it lands in the next test. */
const mailsSent = (n: number) => vi.waitFor(() => expect(mocks.sendEmail).toHaveBeenCalledTimes(n));

const mailTypes = () => mocks.sendEmail.mock.calls.map(([mail]) => mail.type);

beforeEach(() => {
	for (const table of ['users', 'sessions', 'accounts', 'verifications', 'two_factors']) {
		mocks.store[table] = [];
	}
	mocks.env.SJS_REGISTRATION_OPEN = 'true';
	mocks.env.SJS_ADMIN_EMAIL = 'admin@acme.io';
	delete mocks.env.SJS_REGISTRATION_APPROVAL;
	mocks.sendEmail.mockReset().mockResolvedValue({});
	mocks.allow.mockReset().mockResolvedValue(true);
	mocks.allowTry.mockReset().mockResolvedValue(true);
	mocks.allowDomain.mockReset().mockResolvedValue(true);
	mocks.allowReset.mockReset().mockResolvedValue(true);
	mocks.allowResend.mockReset().mockResolvedValue(true);
	mocks.resendRoom.mockReset().mockResolvedValue(true);
	mocks.resetRoom.mockReset().mockResolvedValue(true);
	mocks.allowChange.mockReset().mockResolvedValue(true);
	mocks.allowChanges.mockReset().mockResolvedValue(true);
	mocks.allowSecondFactor.mockReset().mockResolvedValue(true);
	mocks.counted.clear();
	mocks.allowMailbox.mockReset().mockResolvedValue(true);
	mocks.allowMove.mockReset().mockResolvedValue(true);
	mocks.allowSignup.mockReset().mockResolvedValue(true);
	mocks.returnDomain.mockClear();
	mocks.allowOwnDomains.mockReset().mockResolvedValue(true);
	mocks.inviter = null;
	mocks.inviterIsAdmin = false;
	mocks.shareHeldInvite.mockReset().mockResolvedValue(undefined);
	mocks.revokeKeys.mockReset().mockResolvedValue([]);
	mocks.dropDevices.mockReset().mockResolvedValue(undefined);
});

describe('changing the address of an account', () => {
	const change = (cookie: string, body: Record<string, unknown>) =>
		post('/change-email', { newEmail: 'new@acme.io', ...body }, { cookie });

	it('sends the link once the current password is given', async () => {
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();

		const res = await change(cookie, { currentPassword: PASSWORD });

		expect(res.status).toBe(200);
		await vi.waitFor(() => expect(mailTypes()).toEqual(['email_change', 'security_notice']));
		expect(mocks.sendEmail.mock.calls.map(([mail]) => mail.to)).toEqual([
			'new@acme.io',
			'alex@acme.io'
		]);
	});

	it.each([
		['no password', {}],
		['an empty one', { currentPassword: '' }],
		['a wrong one', { currentPassword: 'not the password' }],
		['something that is not text', { currentPassword: { length: 9 } }]
	])('sends nothing with %s', async (_what, body) => {
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();

		const res = await change(cookie, body);

		expect(res.status).toBe(400);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it('sends nothing for an account without a password', async () => {
		const cookie = await signedIn();
		mocks.store.accounts = [];
		mocks.sendEmail.mockClear();

		expect((await change(cookie, { currentPassword: PASSWORD })).status).toBe(400);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it.each([
		['the account', mocks.allowChange],
		['everybody together', mocks.allowChanges]
	])('mails nobody past the number a day of %s', async (_whose, allow) => {
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();
		// A wrong password is no change, and takes nothing of either.
		await change(cookie, { currentPassword: 'a guess' });
		expect(allow).not.toHaveBeenCalled();

		allow.mockResolvedValue(false);
		expect((await change(cookie, { currentPassword: PASSWORD })).status).toBe(429);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
		expect(mocks.allowChange).toHaveBeenCalledWith(mocks.store.users[0].id);
	});

	it('takes nothing of everybody for an account that had its own number', async () => {
		const cookie = await signedIn();
		mocks.allowChange.mockResolvedValue(false);
		await change(cookie, { currentPassword: PASSWORD });
		expect(mocks.allowChanges).not.toHaveBeenCalled();
	});

	it('is counted per account, a wrong password included', async () => {
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();
		await change(cookie, { currentPassword: 'a guess' });
		expect(mocks.allow).toHaveBeenCalledWith(mocks.store.users[0].id);

		mocks.allow.mockResolvedValue(false);
		expect((await change(cookie, { currentPassword: PASSWORD })).status).toBe(429);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it('asks a visitor without a session for one, and counts nothing', async () => {
		expect((await change('', { currentPassword: PASSWORD })).status).toBe(401);
		expect(mocks.allow).not.toHaveBeenCalled();
	});
});

describe('one account per mailbox', () => {
	const emails = () => mocks.store.users.map((u) => u.email);

	it('makes no second one for a tag, answers as for a taken address, and mails the mailbox', async () => {
		await signUp('alex@acme.io');
		await vi.waitFor(() => expect(mailTypes()).toEqual(['verification']));
		mocks.sendEmail.mockClear();

		const taken = await signUp('alex@acme.io');
		const alias = await signUp('Alex+two@acme.io');

		expect([taken.status, alias.status]).toEqual([200, 200]);
		const [a, b] = [await taken.json(), await alias.json()];
		expect(Object.keys(b.user).sort()).toEqual(Object.keys(a.user).sort());
		expect(b.user.email).toBe('alex+two@acme.io');
		expect(emails()).toEqual(['alex@acme.io']);
		expect(mocks.store.accounts).toHaveLength(1);
		await vi.waitFor(() => expect(mailTypes()).toEqual(['account_exists', 'account_exists']));
		const [, [mail]] = mocks.sendEmail.mock.calls;
		expect(mail.to).toBe('alex+two@acme.io');
		expect(mail.html).toContain('alex@acme.io');
	});

	it('makes one of two that are asked for at the same moment', async () => {
		mocks.allowMailbox.mockResolvedValueOnce(true).mockResolvedValue(false);
		const answers = await Promise.all([signUp('alex+1@acme.io'), signUp('alex+2@acme.io')]);
		expect(answers.map((r) => r.status)).toEqual([200, 200]);
		expect(mocks.store.users).toHaveLength(1);
		expect(mocks.allowMailbox).toHaveBeenCalledWith('alex@acme.io');
	});

	it('makes none while another request holds the mailbox, whose account is not there yet', async () => {
		mocks.allowMailbox.mockResolvedValue(false);
		expect((await signUp('alex@acme.io')).status).toBe(200);
		expect(mocks.store.users).toHaveLength(0);
	});

	it('does not hold for the accounts our own code makes', async () => {
		await signUp('alex@acme.io');
		await auth.api.signUpEmail({
			body: { email: 'alex+invited@acme.io', password: PASSWORD, name: 'Alex' }
		});
		expect(emails()).toEqual(['alex@acme.io', 'alex+invited@acme.io']);
	});

	it('moves no account to a mailbox another one has, and says nothing of it', async () => {
		await signUp('sam@acme.io');
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();

		const move = (newEmail: string, currentPassword = PASSWORD) =>
			post('/change-email', { newEmail, currentPassword }, { cookie });
		// Not without the password: it sends mail.
		expect((await move('sam+x@acme.io', 'a guess')).status).toBe(400);
		expect(mocks.sendEmail).not.toHaveBeenCalled();

		const res = await move('sam+x@acme.io');

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ status: true });
		await vi.waitFor(() => expect(mailTypes()).toEqual(['account_exists']));
	});

	it('lets an account move within its own mailbox', async () => {
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();
		await post(
			'/change-email',
			{ newEmail: 'alex+jobs@acme.io', currentPassword: PASSWORD },
			{ cookie }
		);
		await vi.waitFor(() => expect(mailTypes()).toContain('email_change'));
	});

	it('holds one account to a few moves, since each mails an address there', async () => {
		const cookie = await signedIn();
		mocks.allowDomain.mockClear();
		mocks.sendEmail.mockClear();
		mocks.allowMove.mockResolvedValue(false);
		const res = await post(
			'/change-email',
			{ newEmail: 'one@another.io', currentPassword: PASSWORD },
			{ cookie }
		);
		expect(res.status).toBe(429);
		expect(mocks.allowMove).toHaveBeenCalledWith(`${mocks.store.users[0].id}:another.io`);
		expect(mocks.allowDomain).not.toHaveBeenCalled();
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it('mails nobody for an address that is really a list, or a letter', async () => {
		await signUp('sam@acme.io');
		const cookie = await signedIn();
		mocks.sendEmail.mockClear();
		const res = await post(
			'/change-email',
			{ newEmail: 'sam+, one@another.io, Look here@acme.io', currentPassword: PASSWORD },
			{ cookie }
		);
		expect(res.status).toBe(400);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});
});

/** The token of the link in the last mail of this kind to this address. */
async function mailedToken(type: string, to: string): Promise<string> {
	const sent = () =>
		mocks.sendEmail.mock.calls
			.map(([mail]) => mail)
			.findLast((m) => m.type === type && m.to === to);
	await vi.waitFor(() => expect(sent()).toBeTruthy());
	return /\?confirm(?:-email)?=([\w.-]+)/.exec(sent().html)![1];
}

/** Sign in from the page the link opens, which confirms the address. */
const confirmBy = (email: string, token: string, password = PASSWORD) =>
	post('/sign-in/email', { email, password }, { 'x-confirm-token': token });

/** Press "Confirm the change" in Settings. */
const applyChange = (token: string, cookie = '') =>
	auth.api.verifyEmail({
		query: { token },
		headers: new Headers({ cookie }),
		asResponse: true
	});

const user = (email: string) => mocks.store.users.find((u) => u.email === email);

describe('confirming the address of a new account', () => {
	beforeEach(() => {
		mocks.env.SJS_REGISTRATION_APPROVAL = 'auto';
	});

	it('is not done by opening the link', async () => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		const res = await auth.handler(
			new Request(
				`http://localhost:5173/api/auth/verify-email?token=${token}&callbackURL=%2Flogin%3Fredirect%3D%252Fjobs`
			)
		);
		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(`/login?confirm=${token}&redirect=%2Fjobs`);
		expect(user('alex@acme.io')).toMatchObject({ emailVerified: false, is_approved: false });
	});

	it('takes the mail and the password together, and signs in', async () => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');

		// The password alone, as whoever made the account on this address has it.
		expect(
			(await post('/sign-in/email', { email: 'alex@acme.io', password: PASSWORD })).status
		).toBe(401);
		await mailsSent(2);
		// The mail alone, as the owner of the address has it.
		expect((await confirmBy('alex@acme.io', token, 'not that one')).status).toBe(401);
		expect(user('alex@acme.io')!.emailVerified).toBe(false);

		const res = await confirmBy('Alex@acme.io', token);
		expect(res.status).toBe(200);
		expect(res.headers.getSetCookie().join()).toContain('session_token');
		expect(user('alex@acme.io')).toMatchObject({ emailVerified: true, is_approved: true });
	});

	it('takes no link of another account, and none that was made up', async () => {
		await signUp('sam@acme.io');
		await signUp('alex@acme.io');
		const sams = await mailedToken('verification', 'sam@acme.io');
		expect((await confirmBy('alex@acme.io', sams)).status).toBe(401);

		const claims = Buffer.from(JSON.stringify({ email: 'alex@acme.io' })).toString('base64url');
		expect((await confirmBy('alex@acme.io', `e30.${claims}.x`)).status).toBe(401);
		expect(mocks.store.users.map((u) => u.emailVerified)).toEqual([false, false]);
		// One for each sign-up, and a new one for each right password.
		await mailsSent(4);
	});

	it('sends one mail for a sign-up, and the welcome and the note once it is confirmed', async () => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		expect(mailTypes()).toEqual(['verification']);
		await confirmBy('alex@acme.io', token);
		await vi.waitFor(() =>
			expect(mailTypes()).toEqual(['verification', 'welcome', 'admin_notification'])
		);
		expect(mocks.sendEmail.mock.calls[2][0].html).toContain('Approved automatically');
	});

	it.each([
		['registration was closed since', 'SJS_REGISTRATION_OPEN', 'false'],
		['approval is by hand since', 'SJS_REGISTRATION_APPROVAL', 'manual']
	])('approves nobody when %s', async (_when, key, value) => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		mocks.env[key] = value;
		await confirmBy('alex@acme.io', token);
		expect(user('alex@acme.io')).toMatchObject({ emailVerified: true, is_approved: false });
	});

	it('approves and shares for a device invite, as long as it could make an account', async () => {
		const made = async (email: string) => {
			await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: '' } });
			await confirmBy(email, await mailedToken('verification', email));
			return user(email)!;
		};
		mocks.env.SJS_REGISTRATION_APPROVAL = 'manual';
		mocks.inviter = 'host';
		const first = await made('alex@acme.io');
		expect(first.is_approved).toBe(true);
		expect(mocks.shareHeldInvite).toHaveBeenCalledWith(first.id);

		mocks.env.SJS_REGISTRATION_OPEN = 'false';
		expect((await made('sam@acme.io')).is_approved).toBe(false);
		mocks.inviterIsAdmin = true;
		expect((await made('kim@acme.io')).is_approved).toBe(true);
	});
});

describe('the number of sign-ups for a day', () => {
	it('refuses a sign-up past it, and makes no account', async () => {
		mocks.allowSignup.mockResolvedValue(false);
		expect((await signUp('alex@acme.io')).status).toBe(429);
		expect(mocks.store.users).toHaveLength(0);
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});

	it('is not touched by asking for another link', async () => {
		await signUp('alex@acme.io');
		await mailedToken('verification', 'alex@acme.io');
		mocks.allowSignup.mockClear().mockResolvedValue(false);
		mocks.sendEmail.mockClear();
		await post('/send-verification-email', { email: 'alex@acme.io' });
		await mailedToken('verification', 'alex@acme.io');
		expect(mocks.allowSignup).not.toHaveBeenCalled();
	});

	it('are refused when the day has no room for more, alike for any address', async () => {
		await signUp('alex@acme.io');
		await mailedToken('verification', 'alex@acme.io');
		mocks.sendEmail.mockClear();
		mocks.resendRoom.mockResolvedValue(false);
		for (const email of ['alex@acme.io', 'nobody@acme.io']) {
			const res = await post('/send-verification-email', { email });
			expect(res.status).toBe(503);
			expect(await res.json()).toMatchObject({ code: 'LINKS_FULL' });
		}
		expect(mocks.sendEmail).not.toHaveBeenCalled();
		// An admin's approval sends one from here, whatever strangers asked for.
		await auth.api.sendVerificationEmail({
			body: { email: 'alex@acme.io', callbackURL: '/login' },
			headers: new Headers()
		});
		await mailedToken('verification', 'alex@acme.io');
	});
});

describe('what somebody types about themselves', () => {
	const long = 'x'.repeat(300);
	const withName = (email: string, name: string) =>
		post(
			'/sign-up/email',
			{ email, password: PASSWORD, name },
			{ 'x-terms-version': '2026-01-01' }
		);

	it('is refused when it is too long, whether the address has an account or not', async () => {
		await signUp('alex@acme.io');
		const taken = await withName('alex@acme.io', long);
		const free = await withName('sam@acme.io', long);
		expect([taken.status, free.status]).toEqual([400, 400]);
		expect(await taken.json()).toEqual(await free.json());
		expect((await withName(`alex+${long}@acme.io`, 'Alex')).status).toBe(400);
		expect(mocks.allowMailbox).toHaveBeenCalledTimes(1);
	});

	it('sets no picture, and no long name later', async () => {
		const cookie = await signedIn();
		const update = { name: 'Al', image: 'https://example.com/x.png' };
		expect((await post('/update-user', update, { cookie })).status).toBe(400);
		expect((await post('/update-user', { name: 'Al' }, { cookie })).status).toBe(200);
		expect(user('alex@acme.io')!.name).toBe('Al');
		expect((await post('/update-user', { name: long }, { cookie })).status).toBe(400);
	});

	// Postgres refuses a zero byte after the limits were counted, and a line break
	// in a name ends up in mails.
	it.each(['Alex\0', 'Alex\nMorgan'])('takes no control character in a name: %j', async (name) => {
		expect((await withName('sam@acme.io', name)).status).toBe(400);
		expect(mocks.allowMailbox).not.toHaveBeenCalled();
	});
});

describe('resetting the password', () => {
	it('takes the keys of the account away, and names only our own page in the mail', async () => {
		await signUp('alex@acme.io');
		const { id } = user('alex@acme.io')!;
		mocks.revokeKeys.mockResolvedValue([7]);
		await post('/request-password-reset', {
			email: 'alex@acme.io',
			redirectTo: '/p/somebody/portfolio'
		});
		const sent = () =>
			mocks.sendEmail.mock.calls.map(([m]) => m).find((m) => m.type === 'password_reset');
		await vi.waitFor(() => expect(sent()).toBeTruthy());
		expect(sent().html).not.toContain('somebody');
		const token = /\/reset-password\?token=(\w+)/.exec(sent().html)![1];

		const res = await post('/reset-password', { token, newPassword: 'another horse battery' });
		expect(res.status).toBe(200);
		expect(mocks.revokeKeys).toHaveBeenCalledWith(id);
		expect(mocks.dropDevices).toHaveBeenCalledWith([7]);
	});

	it('mails nobody once the day had as many as it may, and does not say so', async () => {
		await signUp('alex@acme.io');
		mocks.sendEmail.mockClear();
		mocks.allowReset.mockResolvedValue(false);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const res = await post('/request-password-reset', { email: 'alex@acme.io' });
		expect(res.status).toBe(200);
		await vi.waitFor(() => expect(warn).toHaveBeenCalled());
		expect(mocks.sendEmail).not.toHaveBeenCalled();
		warn.mockRestore();
	});
});

describe('the number of accounts a mail domain has for a day', () => {
	beforeEach(() => {
		mocks.env.SJS_REGISTRATION_APPROVAL = 'auto';
	});

	it('is not used by signing up, only by confirming the address, once', async () => {
		await signUp('alex@mail.acme.io');
		expect(mocks.allowDomain).not.toHaveBeenCalled();

		const token = await mailedToken('verification', 'alex@mail.acme.io');
		expect((await confirmBy('alex@mail.acme.io', token)).status).toBe(200);
		expect((await confirmBy('alex@mail.acme.io', token)).status).toBe(200);

		expect(mocks.allowDomain.mock.calls).toEqual([['acme.io']]);
		expect(mocks.allowOwnDomains).toHaveBeenCalledOnce();
		expect(user('alex@mail.acme.io')).toMatchObject({ emailVerified: true, is_approved: true });
	});

	it.each([
		['its domain', () => mocks.allowDomain],
		['all domains together', () => mocks.allowOwnDomains]
	])('has an account past the number of %s confirmed, and waiting', async (_of, limit) => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		mocks.sendEmail.mockClear();
		limit().mockResolvedValue(false);

		expect((await confirmBy('alex@acme.io', token)).status).toBe(200);

		expect(user('alex@acme.io')).toMatchObject({ emailVerified: true, is_approved: false });
		await vi.waitFor(() => expect(mailTypes()).toEqual(['welcome', 'admin_notification']));
		expect(mocks.sendEmail.mock.calls[1][0].html).toContain('waiting for your approval');
	});

	it('gives a domain its place back when all of them together are full', async () => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		mocks.allowOwnDomains.mockResolvedValue(false);
		await confirmBy('alex@acme.io', token);
		expect(mocks.returnDomain.mock.calls).toEqual([['acme.io']]);
	});

	it('takes no approval from an admin', async () => {
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		Object.assign(user('alex@acme.io')!, { is_admin: true, is_approved: true });
		mocks.allowDomain.mockResolvedValue(false);
		await confirmBy('alex@acme.io', token);
		expect(user('alex@acme.io')!.is_approved).toBe(true);
	});

	it('does not hold for a provider that strangers share', async () => {
		await signUp('alex@gmail.com');
		await confirmBy('alex@gmail.com', await mailedToken('verification', 'alex@gmail.com'));
		expect(mocks.allowDomain).not.toHaveBeenCalled();
		expect(mocks.allowOwnDomains).not.toHaveBeenCalled();
	});
});

describe('the mail that asks to confirm an address', () => {
	const signUpInProcess = (email: string) =>
		auth.api.signUpEmail({ body: { email, password: PASSWORD, name: 'Alex Morgan' } });

	it('is not sent for a signup made while an invite is taken up', async () => {
		const { withoutSignupMail } = await import('../signup-mail');
		await withoutSignupMail(() => signUpInProcess('alex@acme.io'));
		await signUpInProcess('sam@acme.io');

		await mailedToken('verification', 'sam@acme.io');
		const confirmations = mocks.sendEmail.mock.calls
			.map(([mail]) => mail)
			.filter((m) => m.type === 'verification');
		expect(confirmations.map((m) => m.to)).toEqual(['sam@acme.io']);
	});
});

describe('the link that changes the address', () => {
	/** Ask for a change and answer the token of the link that was mailed for it. */
	async function linkFor(cookie: string, newEmail = 'new@acme.io'): Promise<string> {
		await post('/change-email', { newEmail, currentPassword: PASSWORD }, { cookie });
		return await mailedToken('email_change', newEmail);
	}

	it('opens Settings, and changes it there', async () => {
		const cookie = await signedIn();
		const link = await linkFor(cookie);
		const opened = await auth.handler(
			new Request(`http://localhost:5173/api/auth/verify-email?token=${link}`)
		);
		expect(opened.headers.get('location')).toBe(`/settings?confirm-email=${link}`);
		expect(mocks.store.users[0].email).toBe('alex@acme.io');

		mocks.sendEmail.mockClear();
		expect((await applyChange(link, cookie)).status).toBe(200);
		expect(mocks.store.users[0].email).toBe('new@acme.io');
		// What a new account gets is not for one that moves.
		await new Promise((done) => setTimeout(done, 20));
		expect(mocks.sendEmail.mock.calls.filter(([mail]) => mail.type === 'welcome')).toEqual([]);
	});

	it('is worth nothing once another account has the mailbox', async () => {
		const link = await linkFor(await signedIn());
		await signUp('new+first@acme.io');
		expect((await applyChange(link)).status).toBe(401);
		expect(mocks.store.users[0].email).toBe('alex@acme.io');
	});

	it('changes it to another spelling of the mailbox the account has', async () => {
		const link = await linkFor(await signedIn(), 'alex+jobs@acme.io');
		expect((await applyChange(link)).status).toBe(200);
		expect(mocks.store.users[0].email).toBe('alex+jobs@acme.io');
	});

	it('gives a mailbox to one of two accounts that move there at the same moment', async () => {
		const mine = await linkFor(await signedIn(), 'new+1@acme.io');
		await signedIn('sam@acme.io');
		const session = await signedIn('sam@acme.io');
		const theirs = await linkFor(session, 'new+2@acme.io');
		mocks.allowMailbox.mockClear();
		mocks.allowMailbox.mockResolvedValueOnce(true).mockResolvedValue(false);

		const answers = await Promise.all([applyChange(mine), applyChange(theirs)]);

		expect(answers.map((r) => r.status).sort()).toEqual([200, 401]);
		expect(mocks.allowMailbox.mock.calls).toEqual([['new@acme.io'], ['new@acme.io']]);
		expect(mocks.store.users.filter((u) => /^new/.test(u.email as string))).toHaveLength(1);
	});

	it('counts for the domain, once, and is worth nothing past its number', async () => {
		const cookie = await signedIn();
		const link = await linkFor(cookie, 'one@another.io');
		expect(mocks.allowDomain).not.toHaveBeenCalled();
		await applyChange(link);
		expect((await applyChange(link)).status).toBe(401);
		expect(mocks.allowDomain.mock.calls).toEqual([['another.io']]);

		mocks.allowDomain.mockResolvedValue(false);
		const next = await linkFor(await signedIn('one@another.io'), 'two@third.io');
		expect((await applyChange(next)).status).toBe(401);
		expect(mocks.store.users[0].email).toBe('one@another.io');
	});

	it('counts a mailbox for the domain once a day, however often accounts move to it', async () => {
		const cookie = await signedIn();
		await applyChange(await linkFor(cookie, 'one@another.io'));
		await applyChange(await linkFor(await signedIn('one@another.io'), 'back@acme.io'));
		mocks.allowDomain.mockClear();

		const again = await linkFor(await signedIn('back@acme.io'), 'one+2@another.io');
		expect((await applyChange(again)).status).toBe(200);
		expect(mocks.allowDomain).not.toHaveBeenCalled();
	});

	it('does not let a mailbox in that was refused before', async () => {
		const cookie = await signedIn();
		mocks.allowDomain.mockResolvedValue(false);
		const link = await linkFor(cookie, 'one@another.io');
		expect((await applyChange(link)).status).toBe(401);
		expect((await applyChange(link)).status).toBe(401);
		expect(mocks.allowDomain).toHaveBeenCalledTimes(2);
		expect(mocks.store.users[0].email).toBe('alex@acme.io');
	});

	it('is worth nothing once the password was changed after it', async () => {
		const cookie = await signedIn();
		const link = await linkFor(cookie);
		vi.useFakeTimers({ now: Date.now() + 5_000, toFake: ['Date'] });
		try {
			const changed = await post(
				'/change-password',
				{ currentPassword: PASSWORD, newPassword: 'another horse battery' },
				{ cookie }
			);
			expect(changed.status).toBe(200);
			expect((await applyChange(link)).status).toBe(401);
		} finally {
			vi.useRealTimers();
		}
		expect(mocks.store.users[0].email).toBe('alex@acme.io');
	});
});

describe('guessing the password from an open session', () => {
	it('has no endpoint that only says whether it is right', async () => {
		const cookie = await signedIn();
		expect((await post('/verify-password', { password: PASSWORD }, { cookie })).status).toBe(404);
	});

	it.each([
		['/change-password', { currentPassword: PASSWORD, newPassword: 'another horse battery' }],
		['/two-factor/enable', { password: PASSWORD }],
		['/two-factor/disable', { password: PASSWORD }],
		['/two-factor/get-totp-uri', { password: PASSWORD }],
		['/two-factor/generate-backup-codes', { password: PASSWORD }]
	])('is counted per account on %s', async (path, body) => {
		const cookie = await signedIn();
		mocks.allowTry.mockResolvedValue(false);
		expect((await post(path, body, { cookie })).status).toBe(429);
		expect(mocks.allowTry).toHaveBeenCalledWith(mocks.store.users[0].id);
	});
});

describe('turning two-step sign-in on and off', () => {
	it.each(['/two-factor/enable', '/two-factor/disable'])(
		'is held to a number a day on %s, as each mails the account',
		async (path) => {
			const cookie = await signedIn();
			mocks.allowSecondFactor.mockResolvedValue(false);
			expect((await post(path, { password: PASSWORD }, { cookie })).status).toBe(429);
			expect(mocks.allowSecondFactor).toHaveBeenCalledWith(mocks.store.users[0].id);
		}
	);

	it('leaves the other requests with a password out of that number', async () => {
		const cookie = await signedIn();
		await post('/two-factor/generate-backup-codes', { password: PASSWORD }, { cookie });
		expect(mocks.allowSecondFactor).not.toHaveBeenCalled();
	});
});

it('refuses a reset when the day has no room for more, alike for any address', async () => {
	await signUp('alex@acme.io');
	mocks.sendEmail.mockClear();
	mocks.resetRoom.mockResolvedValue(false);
	for (const email of ['alex@acme.io', 'nobody@acme.io']) {
		const res = await post('/request-password-reset', { email });
		expect(res.status).toBe(503);
		expect((await res.json()).message).toContain('try again in a few hours');
	}
	expect(mocks.sendEmail).not.toHaveBeenCalled();
});

describe('whether an address has an account', () => {
	/** A mail provider that takes until the test ends. */
	const neverSends = () => mocks.sendEmail.mockReturnValue(new Promise(() => {}));

	it('does not show in how long a reset request takes', async () => {
		await signUp('alex@acme.io');
		mocks.sendEmail.mockClear();
		neverSends();

		const known = await post('/request-password-reset', { email: 'alex@acme.io' });
		const unknown = await post('/request-password-reset', { email: 'nobody@acme.io' });

		expect(await known.json()).toEqual(await unknown.json());
		// It is on its way all the same.
		expect(mailTypes()).toEqual(['password_reset']);
	});

	it('does not show in how long a signup takes', async () => {
		neverSends();
		expect((await signUp('alex@acme.io')).status).toBe(200);
		await vi.waitFor(() => expect(mailTypes()).toEqual(['verification']));
	});

	it.each(['manual', 'auto'])('does not show in the answer to a signup (%s)', async (approval) => {
		mocks.env.SJS_REGISTRATION_APPROVAL = approval;
		const shape = async (res: Response) => {
			const body = await res.json();
			const { id, email, createdAt, updatedAt, terms_accepted_at, ...rest } = body.user;
			for (const date of [createdAt, updatedAt, terms_accepted_at]) {
				expect(Date.parse(date)).toBeGreaterThan(Date.now() - 60_000);
			}
			// A column nobody filled is null out of Postgres and missing out of the
			// in-memory store.
			const filled = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null));
			return { token: body.token, filled, keys: Object.keys(filled), id: id.length, email };
		};

		const fresh = await shape(await signUp('alex@acme.io'));
		const taken = await shape(await signUp('alex@acme.io'));

		expect(fresh.filled.terms_version).toBe('2026-01-01');
		expect(fresh.filled.is_approved).toBe(false);
		expect(taken).toEqual(fresh);
		expect(mocks.store.users).toHaveLength(1);
	});

	it('logs a mail that fails, and answers all the same', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await signUp('alex@acme.io');
		const token = await mailedToken('verification', 'alex@acme.io');
		mocks.sendEmail.mockRejectedValue(new Error('provider down'));

		expect((await signUp('sam@acme.io')).status).toBe(200);
		expect((await confirmBy('alex@acme.io', token)).status).toBe(200);

		await vi.waitFor(() => {
			const said = error.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
			expect(said).toContain('Failed to send welcome email');
			expect(said).toContain('Failed to send admin notification');
			expect(said).toContain('Failed to run background task');
		});
		error.mockRestore();
	});
});

describe('turning two-step sign-in on', () => {
	it('ends the sessions that were opened with the password alone', async () => {
		const other = await signedIn();
		const mine = await signedIn();
		expect(mocks.store.sessions).toHaveLength(2);

		const enabled = await post('/two-factor/enable', { password: PASSWORD }, { cookie: mine });
		const { totpURI } = await enabled.json();
		// Asked for and not yet confirmed: nobody is signed out.
		expect(mocks.store.sessions).toHaveLength(2);

		const { createOTP } = await import('@better-auth/utils/otp');
		const { base32 } = await import('@better-auth/utils/base32');
		const secret = new TextDecoder().decode(
			base32.decode(new URL(totpURI).searchParams.get('secret')!)
		);
		const verified = await post(
			'/two-factor/verify-totp',
			{ code: await createOTP(secret).totp() },
			{ cookie: mine }
		);
		expect(verified.status).toBe(200);

		const session = (cookie: string) =>
			auth.api.getSession({ headers: new Headers({ cookie }) }).then((s) => s?.user.email ?? null);
		const renewed = verified.headers
			.getSetCookie()
			.map((c) => c.split(';')[0])
			.join('; ');
		expect(await session(other)).toBeNull();
		expect(await session(renewed)).toBe('alex@acme.io');
	});
});

// SEC-133: signing up and then signing in must not tell whether the address was free.
describe('signing in to an account that is not confirmed', () => {
	const signIn = (email: string, password = PASSWORD, headers: Record<string, string> = {}) =>
		post('/sign-in/email', { email, password }, headers);
	const answer = async (res: Response) => ({
		status: res.status,
		statusText: res.statusText,
		headers: [...res.headers.keys()].sort(),
		body: await res.json()
	});

	it('answers a right password as any wrong one', async () => {
		await signedIn('sam@acme.io');
		await signUp('alex@acme.io');

		const taken = await answer(await signIn('sam@acme.io', 'somebody elses'));
		expect(taken.status).toBe(401);
		expect(await answer(await signIn('alex@acme.io'))).toEqual(taken);
		expect(await answer(await signIn('Alex@acme.io', 'not that one'))).toEqual(taken);
		expect(await answer(await signIn('nobody@acme.io'))).toEqual(taken);
		await mailsSent(3);
	});

	it('answers a password that is too long alike for every address', async () => {
		await signedIn('sam@acme.io');
		await signUp('alex@acme.io');
		const long = 'x'.repeat(200);
		const taken = await answer(await signIn('sam@acme.io', long));
		expect(await answer(await signIn('alex@acme.io', long))).toEqual(taken);
	});

	it('mails a new link that works, with the page they wanted, for a right password only', async () => {
		const cookie = await signedIn('sam@acme.io');
		await signUp('alex@acme.io');
		await mailedToken('verification', 'alex@acme.io');
		mocks.sendEmail.mockClear();

		await signIn('alex@acme.io', 'not that one');
		// Also in a browser where another account is signed in.
		await signIn('alex@acme.io', PASSWORD, {
			cookie,
			'x-confirmed-url': '/login?redirect=%2Fjobs'
		});

		const token = await mailedToken('verification', 'alex@acme.io');
		expect(mailTypes()).toEqual(['verification']);
		expect(mocks.sendEmail.mock.calls[0][0].html).toContain('redirect=%2Fjobs');
		expect((await confirmBy('alex@acme.io', token)).status).toBe(200);
	});

	it('takes the new link from the number for a day that links sent again have', async () => {
		await signUp('alex@acme.io');
		await mailedToken('verification', 'alex@acme.io');
		mocks.sendEmail.mockClear();
		mocks.allowResend.mockClear().mockResolvedValue(false);
		expect((await signIn('alex@acme.io')).status).toBe(401);
		await vi.waitFor(() => expect(mocks.allowResend).toHaveBeenCalled());
		expect(mocks.sendEmail).not.toHaveBeenCalled();
	});
});
