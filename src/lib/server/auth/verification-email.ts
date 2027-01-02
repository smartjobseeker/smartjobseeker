/**
 * The mail behind better-auth's `emailVerification.sendVerificationEmail`, which
 * is really two mails.
 *
 * better-auth sends both through that one hook: verifying the address a new
 * account signed up with, and verifying the address a signed-in user is
 * changing to. For a change it passes the user with `email` already set to the
 * NEW address, while the stored row still holds the old one, and that
 * difference is the only thing that tells the two apart.
 *
 * The change used to have a mail of its own, set as
 * `user.changeEmail.sendChangeEmailVerification`. better-auth dropped that
 * option (1.7.5 has no trace of it), so from then on a change got the generic
 * "Verify your email address" mail, which never says what is being changed.
 */
import { button, escapeHtml, mailHtml } from '#lib/server/email/layout.ts';
import { unconfirmedAccountDays } from '#lib/server/auth/registration.ts';
import type { EmailType } from '#lib/server/email/index.ts';

export interface VerificationMail {
	to: string;
	subject: string;
	html: string;
	type: EmailType;
	userId: string;
}

/**
 * @param user        What better-auth passes: for a change, `email` is the new address.
 * @param url         The verification link.
 * @param storedEmail The address on the user's row, or null when there is no row.
 */
export function verificationMail(
	user: { id: string; email: string },
	url: string,
	storedEmail: string | null
): VerificationMail {
	const isChange = storedEmail !== null && storedEmail.toLowerCase() !== user.email.toLowerCase();

	if (isChange) {
		return {
			to: user.email,
			subject: 'Verify your new email address',
			html: mailHtml({
				title: 'Verify your new email address',
				body: `<p>Confirm that the email address of your account changes to <strong>${escapeHtml(user.email)}</strong>. Open the link while you are signed in to that account. It works for 1 hour.</p>
        ${button(url, 'Verify email address')}
        <p>If you didn't ask for this, you can ignore this email.</p>`
			}),
			type: 'email_change',
			userId: user.id
		};
	}

	const days = unconfirmedAccountDays();
	return {
		to: user.email,
		subject: 'Verify your email address',
		html: mailHtml({
			title: 'Verify your email address',
			body: `<p>Open the link and sign in with the password you chose: that confirms this address is yours. The link works for 1 hour; after that, signing in sends you a new one.</p>
        ${button(url, 'Verify email address')}
        <p>If you didn't ask for this, you can ignore this email.${days > 0 ? ` An account that isn't confirmed is removed after ${days} days.` : ''}</p>`
		}),
		type: 'verification',
		userId: user.id
	};
}

/**
 * The note the OLD address gets when a change is asked for, or null when this
 * is not a change.
 *
 * The change itself is confirmed from the new address alone, so without this
 * the person who reads the old one learns nothing until they can no longer
 * sign in: someone at an unlocked laptop could move an account away in two
 * clicks. The note carries no link. It says what was asked and what to do if
 * it was not them, while their password still works.
 */
export function emailChangeNotice(
	user: { id: string; email: string },
	storedEmail: string | null
): VerificationMail | null {
	if (storedEmail === null || storedEmail.toLowerCase() === user.email.toLowerCase()) return null;
	return {
		to: storedEmail,
		subject: 'A change of your email address was requested',
		html: mailHtml({
			title: 'Your email address is being changed',
			body: `<p>Someone signed in to your account asked to change its email address to <strong>${escapeHtml(user.email)}</strong>. The change happens when it is confirmed with the link sent to that address.</p>
        <p>If this was you, there is nothing to do here.</p>
        <p>If it was not, sign in and change your password now, which signs every other browser out, and then check the address under Settings. My Devices and Connected Apps keep working with a new password: disconnect there what isn't yours.</p>`
		}),
		// Not one of the kinds that are counted per mailbox: the caller chooses how
		// many changes there are, and the one that goes unannounced (SEC-014).
		type: 'security_notice',
		userId: user.id
	};
}
