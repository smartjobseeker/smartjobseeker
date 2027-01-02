/**
 * The link that confirms an address, for someone who signs in without having
 * followed it. It works for an hour, so whoever came back later had no way in:
 * signing in only said "Email not verified", and nothing sent another.
 */

/**
 * The header a sign-in carries the link's token in. The link opens the sign-in
 * form, and the address is confirmed once the account's password was right
 * (server/auth/confirm-link.ts).
 */
export const CONFIRM_HEADER = 'x-confirm-token';

/**
 * What is asked of better-auth as the place to go to after confirming. It carries
 * the page the visitor was on its way to; the mail's own link is made by
 * `confirmPath` in server/auth/confirm-link.ts.
 */
export function confirmedURL(wanted?: string | null): string {
	return `/login${wanted ? `?redirect=${encodeURIComponent(wanted)}` : ''}`;
}

/** better-auth's code for a right password on an address still to be confirmed. */
export const NOT_CONFIRMED = 'EMAIL_NOT_VERIFIED';

/** Our code for a day on which no further links can be sent (server/auth/signup-room.ts). */
export const LINKS_FULL = 'LINKS_FULL';

type SendLink = (request: {
	email: string;
	callbackURL: string;
}) => Promise<{ error: { status: number; code?: string } | null }>;

/**
 * Send a new link, and say what happened in words. `sent` is false when no
 * mail went out by this request.
 */
export async function sendNewConfirmLink(
	send: SendLink,
	email: string,
	wanted?: string | null
): Promise<{ sent: boolean; message: string }> {
	const notYet = 'Your email address is not confirmed yet.';
	const { error } = await send({ email, callbackURL: confirmedURL(wanted) });
	if (!error) {
		return {
			sent: true,
			message: `${notYet} We've sent a new link to ${email}. Open it within an hour and sign in there. Check your spam folder if you don't see it.`
		};
	}
	if (error.code === LINKS_FULL) {
		return {
			sent: false,
			message: `${notYet} We can't send a new link right now, because so many were asked for today. Sign in again in a few hours to get one.`
		};
	}
	return {
		sent: false,
		message:
			error.status === 429
				? `${notYet} We've just sent you a link: check your inbox and spam folder, or sign in again in a minute for a new one.`
				: `${notYet} We couldn't send you a new link just now. Try again in a few minutes.`
	};
}
