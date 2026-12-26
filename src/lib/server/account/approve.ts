/**
 * What an approval tells the account it is about.
 *
 * The welcome mail and the page after signing up both promise an email the
 * moment the account is activated, and until 2026-12-26 nothing sent it.
 */

import { confirmedURL } from '#lib/confirm-address.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { activationMail } from '#lib/server/auth/account-emails.ts';
import { auth } from '#lib/server/auth/better-auth.ts';

export interface ApprovedAccount {
	id: string;
	email: string;
	emailVerified: boolean | null;
	suspended_at: Date | null;
	deletion_requested_at: Date | null;
}

/**
 * Tell someone their account is approved. Returns whether a mail went out:
 * an account that is suspended or on its way out still can't be used, so it
 * hears nothing. Throws when a mail could not be sent.
 */
export async function announceApproval(user: ApprovedAccount): Promise<boolean> {
	if (user.suspended_at || user.deletion_requested_at) return false;

	// The link from signing up works for an hour and an approval usually takes
	// longer, so an address still to be confirmed needs a new one. It goes
	// first: the activation mail says it is there.
	if (!user.emailVerified) {
		await auth.api.sendVerificationEmail({
			body: { email: user.email, callbackURL: confirmedURL() },
			headers: new Headers()
		});
	}
	await sendEmail(activationMail(user, user.emailVerified === true));
	return true;
}
