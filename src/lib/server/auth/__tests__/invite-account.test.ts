/**
 * The account an invite makes. An admin's invite was mailed to its address, so
 * that address counts as confirmed: without it the new account could not sign
 * in until a second mail came and was followed. A device invite's address is
 * typed by whoever opened the link, and stays unconfirmed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	existing: undefined as Record<string, unknown> | undefined,
	set: vi.fn(),
	signUpEmail: vi.fn(),
	mailHeldAtSignup: undefined as boolean | undefined,
	countInvitedAddress: vi.fn(),
	updatedRows: [{ id: 'u1' }] as { id: string }[],
	lookedUp: [] as unknown[]
}));

// What an account is looked up by, readable without a database.
vi.mock('drizzle-orm', async (original) => ({
	...(await original<typeof import('drizzle-orm')>()),
	eq: (_column: unknown, value: unknown) => ({ eq: value })
}));

vi.mock('#lib/server/db/index.ts', () => {
	const db = {
		transaction: (run: (tx: unknown) => unknown) => run(db),
		select: () => ({
			from: () => ({
				where: () => ({
					for: async () => (mocks.existing ? [{ email: 'alex@acme.io', ...mocks.existing }] : [])
				})
			})
		}),
		query: {
			users: {
				findFirst: async ({ where }: { where: unknown }) => {
					mocks.lookedUp.push(where);
					return mocks.existing;
				}
			}
		},
		delete: () => ({ where: async () => undefined }),
		insert: () => ({ values: async () => undefined }),
		update: () => ({
			set: (values: Record<string, unknown>) => {
				mocks.set(values);
				const done = Promise.resolve(undefined);
				return { where: () => Object.assign(done, { returning: async () => mocks.updatedRows }) };
			}
		})
	};
	return { db, dbDirect: db };
});
vi.mock('#lib/server/auth/better-auth.ts', async () => {
	const { signupMailHeld } = await import('#lib/server/auth/signup-mail.ts');
	return {
		auth: {
			api: {
				signUpEmail: async (...args: unknown[]) => {
					mocks.mailHeldAtSignup = signupMailHeld();
					return mocks.signUpEmail(...args);
				}
			}
		}
	};
});
vi.mock('#lib/server/auth/signup-gate.ts', () => ({
	countInvitedAddress: mocks.countInvitedAddress
}));

const { createOrLinkAccount } = await import('../invite-account');

const invite = { email: 'alex@acme.io', password: 'correct horse battery', name: 'Alex Morgan' };
const written = () => mocks.set.mock.calls.at(-1)?.[0];

beforeEach(() => {
	mocks.existing = undefined;
	mocks.set.mockReset();
	mocks.signUpEmail.mockReset().mockResolvedValue({ user: { id: 'u1' } });
	mocks.mailHeldAtSignup = undefined;
	mocks.countInvitedAddress.mockReset().mockResolvedValue(undefined);
	mocks.updatedRows = [{ id: 'u1' }];
	mocks.lookedUp = [];
});

describe('an address the invite was mailed to', () => {
	it('is confirmed on a new account, which gets no mail to confirm it', async () => {
		expect(await createOrLinkAccount({ ...invite, mailboxProven: true })).toEqual({
			userId: 'u1'
		});
		expect(mocks.mailHeldAtSignup).toBe(true);
		expect(written()).toMatchObject({ emailVerified: true });
	});

	it("counts toward its domain's number, and the account is not held back for it", async () => {
		await createOrLinkAccount({ ...invite, mailboxProven: true, flags: { is_approved: true } });
		expect(mocks.countInvitedAddress).toHaveBeenCalledWith('alex@acme.io');
		expect(written()).toMatchObject({ is_approved: true });
	});

	it('is not counted again by a second submit, which makes no account', async () => {
		mocks.updatedRows = [];
		await createOrLinkAccount({ ...invite, mailboxProven: true });
		expect(mocks.countInvitedAddress).not.toHaveBeenCalled();
	});

	it('still makes the account when the count fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.countInvitedAddress.mockRejectedValue(new Error('redis down'));
		expect(await createOrLinkAccount({ ...invite, mailboxProven: true })).toEqual({
			userId: 'u1'
		});
	});

	it('confirms an account that was there unconfirmed, and counts it once', async () => {
		mocks.existing = { id: 'u0', emailVerified: false, is_approved: false };
		await createOrLinkAccount({ ...invite, mailboxProven: true });
		expect(written()).toMatchObject({ emailVerified: true });
		expect(mocks.countInvitedAddress).toHaveBeenCalledTimes(1);
		expect(mocks.signUpEmail).not.toHaveBeenCalled();
	});

	it('does not count an account whose address was confirmed already', async () => {
		mocks.existing = { id: 'u0', emailVerified: true, is_approved: true };
		await createOrLinkAccount({ ...invite, mailboxProven: true });
		expect(mocks.countInvitedAddress).not.toHaveBeenCalled();
	});
});

describe('an address somebody typed', () => {
	it('stays unconfirmed and gets the mail to confirm it; its link does the counting', async () => {
		await createOrLinkAccount({ ...invite, flags: { is_approved: true } });
		expect(mocks.mailHeldAtSignup).toBe(false);
		expect(written()).not.toHaveProperty('emailVerified');
		expect(mocks.countInvitedAddress).not.toHaveBeenCalled();
	});

	it('leaves an account that is there unconfirmed', async () => {
		mocks.existing = { id: 'u0', emailVerified: false, is_approved: true };
		await createOrLinkAccount({ ...invite, flags: { is_approved: true } });
		expect(written()).not.toHaveProperty('emailVerified');
		expect(mocks.countInvitedAddress).not.toHaveBeenCalled();
	});
});

describe('an address typed with capitals', () => {
	const typed = { ...invite, email: ' Alex@Acme.io ' };

	it('finds the account that is there, which better-auth stored lowercased', async () => {
		mocks.existing = { id: 'u0', emailVerified: true, is_approved: true };
		expect(await createOrLinkAccount(typed)).toEqual({ userId: 'u0' });
		expect(mocks.lookedUp).toEqual([{ eq: 'alex@acme.io' }]);
		expect(mocks.signUpEmail).not.toHaveBeenCalled();
	});

	it('makes a new account under the lowercased address, and counts that one', async () => {
		await createOrLinkAccount({ ...typed, mailboxProven: true });
		expect(mocks.signUpEmail).toHaveBeenCalledWith({
			body: expect.objectContaining({ email: 'alex@acme.io' })
		});
		expect(mocks.countInvitedAddress).toHaveBeenCalledWith('alex@acme.io');
	});
});
