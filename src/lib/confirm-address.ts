/**
 * The link that confirms an address, for someone who signs in without having
 * followed it. It works for an hour, so whoever comes back later needs another:
 * the server mails one when the password was right (`guardUnconfirmed` in
 * server/auth/better-auth.ts).
 */

/**
 * The header a sign-in carries the link's token in. The link opens the sign-in
 * form, and the address is confirmed once the account's password was right
 * (server/auth/confirm-link.ts).
 */
export const CONFIRM_HEADER = 'x-confirm-token';

/** The header a sign-in carries `confirmedURL` in, for the link it may have sent. */
export const CONFIRMED_URL_HEADER = 'x-confirmed-url';

/**
 * What is asked of better-auth as the place to go to after confirming. It carries
 * the page the visitor was on its way to; the mail's own link is made by
 * `confirmPath` in server/auth/confirm-link.ts.
 */
export function confirmedURL(wanted?: string | null): string {
	return `/login${wanted ? `?redirect=${encodeURIComponent(wanted)}` : ''}`;
}

/** Our code for a day on which no further links can be sent (server/auth/signup-room.ts). */
export const LINKS_FULL = 'LINKS_FULL';

/**
 * better-auth's code for a sign-in that is refused. An address that is still to be
 * confirmed gets the same one, so that nobody can read from it whether an address
 * has an account (SEC-133). The page has to cover both.
 */
export const WRONG_SIGN_IN = 'INVALID_EMAIL_OR_PASSWORD';

export const WRONG_SIGN_IN_MESSAGE =
	"That email address and password don't match, or the address isn't confirmed yet. If you signed up and never confirmed it, check your inbox and spam folder: with the right password, we've just sent you a new link.";
