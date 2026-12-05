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
			html: `
          <h2>Verify your new email</h2>
          <p>Click the link below to confirm changing your email to <strong>${escapeHtml(user.email)}</strong>:</p>
          <p><a href="${escapeHtml(url)}">Verify Email</a></p>
          <p>If you didn't request this, you can safely ignore this email.</p>
          <p>This link will expire in 1 hour.</p>
        `,
			type: 'email_change',
			userId: user.id
		};
	}

	return {
		to: user.email,
		subject: 'Verify your email address',
		html: `
          <h2>Verify your email</h2>
          <p>Click the link below to verify your email address:</p>
          <p><a href="${escapeHtml(url)}">Verify Email</a></p>
          <p>If you didn't request this, you can safely ignore this email.</p>
        `,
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
		html: `
          <h2>Your email address is being changed</h2>
          <p>Someone signed in to your account asked to change its email address to <strong>${escapeHtml(user.email)}</strong>. The change happens when the link sent to that address is followed.</p>
          <p>If this was you, there is nothing to do here.</p>
          <p>If it was not, sign in and change your password now, which signs every other device out, and then check the address under Settings.</p>
        `,
		type: 'email_change',
		userId: user.id
	};
}

export function escapeHtml(str: string): string {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}
