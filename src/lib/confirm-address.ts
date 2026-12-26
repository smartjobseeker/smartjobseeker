/**
 * The link that confirms an address, for someone who signs in without having
 * followed it. It works for an hour, so whoever came back later had no way in:
 * signing in only said "Email not verified", and nothing sent another.
 */

/**
 * Where the link lands: the sign-in form, saying the address is confirmed and
 * still carrying the page the visitor was on its way to. Without it
 * better-auth sends the link to `/`, which says nothing about what happened.
 */
export function confirmedURL(wanted?: string | null): string {
	return `/login?verified=1${wanted ? `&redirect=${encodeURIComponent(wanted)}` : ''}`;
}

/** better-auth's code for a right password on an address still to be confirmed. */
export const NOT_CONFIRMED = 'EMAIL_NOT_VERIFIED';

type SendLink = (request: {
	email: string;
	callbackURL: string;
}) => Promise<{ error: { status: number } | null }>;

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
			message: `${notYet} We've sent a new link to ${email}. Follow it within an hour, then sign in. Check your spam folder if you don't see it.`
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
