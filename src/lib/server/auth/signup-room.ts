/**
 * How many sign-ups the whole service takes in a day.
 *
 * Each sends a mail to an address somebody typed, and the mail plan has a number
 * for the month. Once that is used up nobody gets a link, not for a reset
 * either. So it is sign-ups that stop, before the mail does (SEC-110), and the
 * operator hears of it at half the number and again when it is reached.
 *
 * `SJS_SIGNUPS_PER_DAY` sets the number. Confirmation links asked for again have
 * as many of their own, and so have password resets (20 at least). An account that confirms gets
 * a welcome, and the operator a note, so a full day comes to five times the number
 * in mails.
 */

import { APIError } from 'better-auth/api';
import { LINKS_FULL } from '#lib/confirm-address.ts';
import { sendOpsNotice } from '#lib/server/ops/notify.ts';
import {
	confirmResendsRateLimiter,
	RESETS_PER_DAY,
	resetMailsRateLimiter,
	SIGNUPS_PER_DAY,
	signupNoticeRateLimiter,
	signupsHalfwayRateLimiter,
	signupsRateLimiter
} from '#lib/server/middleware/rate-limit.ts';

const EVERYONE = 'all';

type Send = () => Promise<{ skipped?: boolean } | object | undefined>;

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
export async function sendWithinResends(send: Send): Promise<void> {
	await sendWithin(confirmResendsRateLimiter, 'confirmation link sent again', send);
}

/**
 * Refuse a request for another link while the day has no room for one. Asked
 * before the address is looked at, so that it says nothing about the address:
 * the mail itself goes out after the answer, which would say that one was sent.
 */
export async function requireResendRoom(): Promise<void> {
	if (await confirmResendsRateLimiter.hasRoom(EVERYONE)) return;
	await tell('links');
	throw new APIError('SERVICE_UNAVAILABLE', {
		code: LINKS_FULL,
		message: 'No more confirmation links can be sent at the moment.'
	});
}

/** The same for password resets. The page shows what it says. */
export async function requireResetRoom(): Promise<void> {
	if (await resetMailsRateLimiter.hasRoom(EVERYONE)) return;
	await tell('resets');
	throw new APIError('SERVICE_UNAVAILABLE', {
		message:
			"We can't send a reset link right now, because so many were asked for today. Please try again in a few hours."
	});
}

/** `sendWithinResends` for password resets. Anyone can ask for one for any address. */
export async function sendWithinResets(send: Send): Promise<void> {
	const sent = await sendWithin(resetMailsRateLimiter, 'password reset sent', send);
	if (!sent) await tell('resets');
}

/** False when there was no room. */
async function sendWithin(
	limiter: typeof confirmResendsRateLimiter,
	what: string,
	send: Send
): Promise<boolean> {
	if (!(await limiter.consumeKey(EVERYONE))) {
		console.warn(`[auth] No ${what}: the number for a day is used up`);
		return false;
	}
	const sent = await send();
	if (sent && 'skipped' in sent && sent.skipped) await limiter.giveBack(EVERYONE);
	return true;
}

/** Once a day for each of them. Never in the way of the request itself. */
async function tell(state: 'halfway' | 'full' | 'links' | 'resets'): Promise<void> {
	if (!(await signupNoticeRateLimiter.consumeKey(state))) return;
	const notice = {
		full: {
			subject: 'Sign-ups are full for today',
			body: `The number for a day (${SIGNUPS_PER_DAY}, SJS_SIGNUPS_PER_DAY) is used up, so new sign-ups are refused until there is room again. It grows back over the day.\n\nIf these are real people, raise the number, as far as the mail plan allows. If they are not, close registration (SJS_REGISTRATION_OPEN=false).`
		},
		halfway: {
			subject: 'Many sign-ups today',
			body: `More than half of the number for a day (${SIGNUPS_PER_DAY}, SJS_SIGNUPS_PER_DAY) is used. Past it, new sign-ups are refused.`
		},
		links: {
			subject: 'Confirmation links are full for today',
			body: `The number for a day (${SIGNUPS_PER_DAY}, SJS_SIGNUPS_PER_DAY) is used up, so nobody gets a new link until there is room again. It grows back over the day. Whoever signs up still gets the first one. Admin → Email shows whom they went to.`
		},
		resets: {
			subject: 'Password resets are full for today',
			body: `The number for a day (${RESETS_PER_DAY}) is used up, so no password reset is mailed until there is room again. It grows back over the day. So many at once are hardly people who forgot theirs: Admin → Email shows whom they went to.`
		}
	}[state];
	void sendOpsNotice(notice).catch((err) =>
		console.error('[auth] Failed to tell of the number of sign-ups:', err)
	);
}
