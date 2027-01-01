/**
 * How many sign-ups the whole service takes in a day.
 *
 * Each sends a mail to an address somebody typed, and the mail plan has a number
 * for the month. Once that is used up nobody gets a link, not for a reset
 * either. So it is sign-ups that stop, before the mail does (SEC-110), and the
 * operator hears of it at half the number and again when it is reached.
 *
 * `SJS_SIGNUPS_PER_DAY` sets the number. Confirmation links asked for again have
 * as many of their own, so the two come to at most twice that in mails.
 */

import { APIError } from 'better-auth/api';
import { sendOpsNotice } from '#lib/server/ops/notify.ts';
import {
	confirmResendsRateLimiter,
	SIGNUPS_PER_DAY,
	signupNoticeRateLimiter,
	signupsHalfwayRateLimiter,
	signupsRateLimiter
} from '#lib/server/middleware/rate-limit.ts';

const EVERYONE = 'all';

export const SIGNUPS_FULL_MESSAGE =
	'We have had a lot of sign-ups today and take no more for the moment. Please try again in a few hours.';

/** Count one more mail a stranger can have sent by signing up. False when there is no room. */
export async function takeSignupPlace(): Promise<boolean> {
	const room = await signupsRateLimiter.consumeKey(EVERYONE);
	const calm = await signupsHalfwayRateLimiter.consumeKey(EVERYONE);
	if (!room) await tell('full');
	else if (!calm) await tell('halfway');
	return room;
}

/** The same for the sign-up endpoint, which refuses. */
export async function requireSignupPlace(): Promise<void> {
	if (await takeSignupPlace()) return;
	throw new APIError('TOO_MANY_REQUESTS', { message: SIGNUPS_FULL_MESSAGE });
}

/**
 * Send another confirmation link, when the day has room for one. A mail that was
 * not sent, because its address had too many, leaves the room as it was: otherwise
 * asking again and again for one account would use it up for everybody.
 */
export async function sendWithinResends(
	send: () => Promise<{ skipped?: boolean } | object | undefined>
): Promise<void> {
	if (!(await confirmResendsRateLimiter.consumeKey(EVERYONE))) {
		console.warn('[auth] No confirmation link sent again: the number for a day is used up');
		return;
	}
	const sent = await send();
	if (sent && 'skipped' in sent && sent.skipped) {
		await confirmResendsRateLimiter.giveBack(EVERYONE);
	}
}

/** Once a day for each of the two. Never in the way of the sign-up itself. */
async function tell(state: 'halfway' | 'full'): Promise<void> {
	if (!(await signupNoticeRateLimiter.consumeKey(state))) return;
	const notice =
		state === 'full'
			? {
					subject: 'Sign-ups are full for today',
					body: `The number for a day (${SIGNUPS_PER_DAY}, SJS_SIGNUPS_PER_DAY) is used up, so new sign-ups are refused until there is room again. It grows back over the day.\n\nIf these are real people, raise the number, as far as the mail plan allows. If they are not, close registration (SJS_REGISTRATION_OPEN=false).`
				}
			: {
					subject: 'Many sign-ups today',
					body: `More than half of the number for a day (${SIGNUPS_PER_DAY}, SJS_SIGNUPS_PER_DAY) is used. Past it, new sign-ups are refused.`
				};
	void sendOpsNotice(notice).catch((err) =>
		console.error('[auth] Failed to tell of the number of sign-ups:', err)
	);
}
