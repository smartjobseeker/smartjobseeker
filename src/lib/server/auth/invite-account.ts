/**
 * Account provisioning for invite flows.
 *
 * Shared by the email signup-invite (`/signup/invite`) and the device-share
 * invite (`/invite/[token]`): given an email + password, either create a brand
 * new credential account or re-key an existing user, then apply the invite's
 * permission flags. Factored out so both routes provision accounts identically.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { accounts, sessions, users } from '#lib/server/db/schema.ts';
import { auth } from '#lib/server/auth/better-auth.ts';
import { countInvitedAddress } from '#lib/server/auth/signup-gate.ts';
import { withoutSignupMail } from '#lib/server/auth/signup-mail.ts';
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

/**
 * Hash a password using the same algorithm as Better Auth (scrypt).
 * Format: "salt_hex:key_hex" — compatible with Better Auth's default hasher.
 */
async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16).toString('hex');
	const key = (await scryptAsync(password, salt, 64)) as Buffer;
	return `${salt}:${key.toString('hex')}`;
}

/** Permission flags an invite can set on the provisioned account. */
export interface InviteAccountFlags {
	is_approved?: boolean;
	is_staff?: boolean;
	is_admin?: boolean;
}

/**
 * The account an invite was sent to, or null once its address is another. The
 * link went to the old mailbox, which says nothing about the account any more.
 */
export async function invitedAccount(accountId: string, invitedAddress: string) {
	const user = await db.query.users.findFirst({ where: eq(users.id, accountId) });
	const same = user?.email?.toLowerCase() === invitedAddress.trim().toLowerCase();
	return user && same ? user : null;
}

/**
 * Create or re-key an account for an invited email and apply permission flags.
 *
 * - **Existing user** (invite sent after the user already existed): wipe their
 *   sessions + accounts and install a fresh credential account with the new
 *   password. Unspecified flags fall back to the user's current values, so an
 *   existing admin/staff is never silently downgraded.
 * - **New user**: create via Better Auth (handles hashing + account row).
 *   Unspecified flags default to `false`.
 *
 * `mailboxProven`: the invite was mailed to this address and its link was
 * followed, so the address counts as confirmed. The account can sign in at
 * once, gets no "confirm your address" mail, and counts toward its mail
 * domain's number for the day without being held back by it. Not for an
 * address somebody typed (a device invite): that one is confirmed by its link.
 *
 * `accountId`: the account the invite was sent to, when it existed by then. Only
 * that account is re-keyed, and only while it has the invite's address: no other
 * account that has the address now, and never a new one (SEC-089).
 *
 * Returns the user id so callers can act on the account (e.g. grant a device
 * share). Throws on failure — callers should surface a form error.
 */
export async function createOrLinkAccount(params: {
	email: string;
	password: string;
	name?: string;
	flags?: InviteAccountFlags;
	mailboxProven?: boolean;
	accountId?: string;
}): Promise<{ userId: string }> {
	const { password, name, flags, mailboxProven = false, accountId } = params;
	// better-auth stores an address lowercased: looked up as typed, `Alex@acme.io`
	// misses the account of `alex@acme.io`, and its signup answers with a made-up user.
	const email = params.email.trim().toLowerCase();

	const existingUser = accountId
		? await invitedAccount(accountId, email)
		: await db.query.users.findFirst({ where: eq(users.email, email) });
	if (accountId && !existingUser) {
		throw new Error('This invitation link is invalid or has expired.');
	}

	if (existingUser) {
		await db.delete(sessions).where(eq(sessions.userId, existingUser.id));
		await db.delete(accounts).where(eq(accounts.userId, existingUser.id));

		const hashedPassword = await hashPassword(password);
		await db.insert(accounts).values({
			id: crypto.randomUUID(),
			userId: existingUser.id,
			accountId: existingUser.id,
			providerId: 'credential',
			password: hashedPassword,
			createdAt: new Date(),
			updatedAt: new Date()
		});

		await db
			.update(users)
			.set({
				is_approved: flags?.is_approved ?? existingUser.is_approved,
				is_staff: flags?.is_staff ?? existingUser.is_staff,
				is_admin: flags?.is_admin ?? existingUser.is_admin,
				...(mailboxProven ? { emailVerified: true } : {})
			})
			.where(eq(users.id, existingUser.id));

		if (mailboxProven && !existingUser.emailVerified) await countDomain(email);
		return { userId: existingUser.id };
	}

	const signUp = () => auth.api.signUpEmail({ body: { email, password, name: name || '' } });
	const result = await (mailboxProven ? withoutSignupMail(signUp) : signUp());
	if (!result.user) {
		throw new Error('Failed to create account');
	}

	const updated = await db
		.update(users)
		.set({
			is_approved: flags?.is_approved ?? false,
			is_staff: flags?.is_staff ?? false,
			is_admin: flags?.is_admin ?? false,
			...(mailboxProven ? { emailVerified: true } : {})
		})
		.where(eq(users.id, result.user.id))
		.returning({ id: users.id });

	// better-auth answers a signup for a taken address with a made-up user, which
	// matches no row: a second submit of the same invite. Count the address once.
	if (mailboxProven && updated.length > 0) await countDomain(email);
	return { userId: result.user.id };
}

/** The account is made by now, so a count that fails must not undo the invite. */
async function countDomain(email: string): Promise<void> {
	await countInvitedAddress(email).catch((err) =>
		console.error('[invite] Failed to count the mail domain of an invited address:', err)
	);
}
