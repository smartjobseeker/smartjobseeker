/**
 * The gate in front of `/sign-up/email`.
 *
 * Turnstile and the registration flag gate the **endpoint**, not the page: a
 * form that checks a token and then calls `/sign-up/email` itself protects
 * nothing, because the caller can skip the form. So everything arriving over
 * HTTP passes through here.
 *
 * It lives in its own module rather than inline in `better-auth.ts` because the
 * branch below is a security boundary, and pinning a security boundary should
 * not require standing up an auth instance and a database.
 */

import { APIError } from 'better-auth/api';
import { verifyTurnstileToken } from '#lib/server/auth/turnstile.ts';
import { forwardedAddress } from '#lib/server/net/forwarded-address.ts';
import { autoApproveSignups, registrationOpen } from '#lib/server/auth/registration.ts';
import { tokenClaims } from '#lib/server/auth/confirm-link.ts';
import { requireSignupPlace } from '#lib/server/auth/signup-room.ts';
import { isDisposableEmail } from '#lib/server/auth/disposable-email.ts';
import { accountAtMailbox } from '#lib/server/auth/account-at-mailbox.ts';
import { accountExistsMail } from '#lib/server/auth/account-emails.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import {
	isAddress,
	isPublicMailProvider,
	mailboxOf,
	registeredDomain
} from '#lib/server/email/mailbox.ts';
import { termsVersion } from '#lib/server/legal/texts.ts';
import {
	domainMoveRateLimiter,
	emailChangeDayRateLimiter,
	emailChangeRateLimiter,
	emailChangesRateLimiter,
	passwordTryRateLimiter,
	secondFactorChangeRateLimiter,
	signupDomainMailboxRateLimiter,
	signupDomainRateLimiter,
	signupMailboxRateLimiter,
	signupOwnDomainsRateLimiter
} from '#lib/server/middleware/rate-limit.ts';

const TERMS_MESSAGE =
	'Please accept the terms of service and privacy policy. If you already did, reload the page: they have changed since it loaded.';

const DISPOSABLE_MESSAGE =
	"Please use an address you'll keep: disposable email addresses can't be used here.";

/**
 * The slice of better-call's endpoint context this needs. Structural on
 * purpose — the real context carries ~20 more fields, and naming the few that
 * matter is what lets a test construct one honestly.
 */
export interface SignupGateContext {
	/**
	 * Present for every HTTP request (better-call populates it from the
	 * router), absent for in-process `auth.api.*` calls. See `guardSignup`.
	 */
	request?: Request;
	headers?: Headers | null;
	/** The parsed JSON body; `email` on a signup, `newEmail` on a change. */
	body?: { email?: unknown; newEmail?: unknown } | null;
}

/**
 * Refuse a signup that should not happen. Returns silently when it should.
 *
 * Called from `hooks.before` for `/sign-up/email` only.
 */
export async function guardSignup(ctx: SignupGateContext): Promise<void> {
	// Both gates below exist to stop *strangers* registering. Our own
	// server-side code mints accounts through this same endpoint — the
	// demo-template account and each demo user (`#lib/server/demo`) — and it was
	// already authorized before it got here: an admin session, or a valid
	// unexpired invite link. Gating those is not defence, it just breaks the
	// feature, which is exactly what it did between v0.19.0 and this fix: with
	// registration closed, admin "Set as template" answered `Registration is
	// currently closed.` and opening a demo link died in provisioning.
	//
	// `ctx.request` is the discriminator because it cannot be forged in the
	// direction that matters. better-call populates it from the router, so every
	// HTTP request has one; `auth.api.signUpEmail({ body })` invoked in-process
	// has none. There is no way to reach this endpoint over the wire *without* a
	// request object, so an attacker cannot dress up as internal — the worst
	// they can do is arrive as what they already are and hit both checks below.
	//
	// The corollary is a real constraint: anything in-process that calls
	// `signUpEmail` is trusted to have done its own authorization first.
	if (!ctx.request) return;

	// Closing the /signup *route* only hides the form; this is what actually
	// refuses a registration, and it is the check that matters because anything
	// can POST here directly.
	if (!registrationOpen()) {
		throw new APIError('FORBIDDEN', {
			message: 'Registration is currently closed.'
		});
	}

	// The form sends the terms version it showed, as a header for the same
	// reason as the Turnstile token below. Anything but the current one is
	// refused, so an account cannot start without having agreed to the terms
	// that apply, and `signupTermsFields` can record exactly what was agreed
	// to. An instance that publishes no terms asks for none (legal/texts.ts).
	const terms = termsVersion();
	if (terms && ctx.headers?.get('x-terms-version') !== terms) {
		throw new APIError('BAD_REQUEST', { message: TERMS_MESSAGE });
	}

	// Before Turnstile, since it costs nothing and Turnstile costs a call.
	if (typeof ctx.body?.email === 'string' && isDisposableEmail(ctx.body.email)) {
		throw new APIError('BAD_REQUEST', { message: DISPOSABLE_MESSAGE });
	}
	// The token travels as a header rather than a body field — better-auth
	// validates the signup body against the user model and an unknown property
	// is a 400, and a CAPTCHA nonce has no business being on the user model.
	//
	// Skipped entirely when no secret is configured; see `turnstile.ts` for why
	// that is a deliberate open rather than an oversight.
	const token = ctx.headers?.get('x-turnstile-token');
	// What the proxy reported, read past our own hops. Neither header this
	// read before is set by Caddy, which passes them on as the caller wrote
	// them, so the bot check was handed whatever the caller liked, or nothing.
	const ip = ctx.headers ? forwardedAddress(ctx.headers) : null;

	const result = await verifyTurnstileToken(token, ip);
	if (!result.success) {
		console.warn(
			`[auth] Signup rejected by Turnstile: ${(result.errorCodes ?? []).join(', ') || 'no codes'}`
		);
		throw new APIError('BAD_REQUEST', {
			message: 'Captcha verification failed. Please reload the page and try again.'
		});
	}

	// Last, so that only a sign-up that passed everything else takes a place.
	await requireSignupPlace();
}

/** Longer than any name, and shorter than what its column takes. */
const MAX_NAME_CHARS = 100;
/** What a mail server takes at most. */
const MAX_ADDRESS_CHARS = 254;
export const ADDRESS_TOO_LONG = 'That email address is too long.';

export function addressTooLong(email: string): boolean {
	return email.length > MAX_ADDRESS_CHARS;
}

/**
 * Hold what somebody types about themselves to what their row can take, before
 * anything is looked up: past it, making the account failed only for an address
 * that had none, which told the two apart (SEC-118). `image` is the address of a
 * picture, which nothing here asks for.
 */
export function guardUserFields(body: Record<string, unknown> | null | undefined): void {
	const { name, email, image } = body ?? {};
	if (typeof name === 'string' && name.length > MAX_NAME_CHARS) {
		throw new APIError('BAD_REQUEST', {
			message: `Please use a name of at most ${MAX_NAME_CHARS} characters.`
		});
	}
	// Postgres takes no zero byte, and a line break has no place in a name.
	if (typeof name === 'string' && /\p{Cc}/u.test(name)) {
		throw new APIError('BAD_REQUEST', { message: 'That name has a character we cannot use.' });
	}
	if (typeof email === 'string' && addressTooLong(email)) {
		throw new APIError('BAD_REQUEST', { message: ADDRESS_TOO_LONG });
	}
	if (image) throw new APIError('BAD_REQUEST', { message: 'A picture cannot be set here.' });
}

/**
 * Count one more account on a mail domain, and whether it had room today. Only
 * for an address that was just confirmed: counted when an account was asked for,
 * ten made-up addresses would close a domain to everyone on it (SEC-088). One
 * mailbox counts once a day, and only when it had room: a refusal is no pass.
 */
async function domainHasRoom(address: string): Promise<boolean> {
	const domain = registeredDomain(address);
	if (!domain || isPublicMailProvider(domain)) return true;
	const mailbox = mailboxOf(address);
	if (!(await signupDomainMailboxRateLimiter.consumeKey(mailbox))) return true;
	// The domain's own number first: a crowded one takes nothing from the others.
	if (await signupDomainRateLimiter.consumeKey(domain)) {
		if (await signupOwnDomainsRateLimiter.consumeKey('all')) return true;
		await signupDomainRateLimiter.giveBack(domain);
	}
	await signupDomainMailboxRateLimiter.giveBack(mailbox);
	return false;
}

/**
 * Count an address that was confirmed without a link toward its domain's number
 * for the day: one an admin's invite was mailed to (`/signup/invite`). Its
 * account is never held back for it, since the admin chose that person; the
 * count is so that strangers on the same domain still meet the number.
 */
export async function countInvitedAddress(address: string): Promise<void> {
	await domainHasRoom(address);
}

/**
 * Whether an account may be made for this mailbox, and which one is in the way.
 * Holds the mailbox for a moment, so that two requests at once get one account
 * between them. `forUserId`: the account that is moving there.
 */
export async function claimMailbox(
	email: string,
	forUserId?: string
): Promise<{ free: boolean; holder: { id: string; email: string } | null }> {
	const first = await signupMailboxRateLimiter.consumeKey(mailboxOf(email));
	const holder = await accountAtMailbox(email, forUserId);
	return { free: first && !holder, holder };
}

/**
 * One account per mailbox: `name+tag@` arrives where `name@` does, and each
 * account comes with a free allowance (SEC-025). Called from the user-create
 * database hook, for a signup over HTTP only.
 *
 * better-auth answers a FORBIDDEN from that hook as it does a signup with a
 * taken address: a user that looks new, after the same password hash. So the
 * page says nothing about the account that is there, and the mailbox is told.
 */
export async function refuseSecondAccount(
	email: string,
	ctx: { path?: string; request?: Request } | null
): Promise<void> {
	if (!ctx?.request || ctx.path !== '/sign-up/email') return;
	const { free, holder } = await claimMailbox(email);
	if (holder) tellMailbox(holder, email);
	if (!free) {
		throw new APIError('FORBIDDEN', { message: 'This mailbox has an account already.' });
	}
}

/** Not awaited: how long the mail takes would tell what the answer does not. */
export function tellMailbox(
	holder: { id: string; email: string },
	asked: string,
	opts: { fromInvite?: boolean } = {}
): void {
	void sendEmail(accountExistsMail(holder, asked, opts)).catch((err) =>
		console.error('[auth] Failed to tell a mailbox about its account:', err)
	);
}

/**
 * Refuse moving an account to a disposable address. Called from `hooks.before`
 * for `/change-email`, so the signup check cannot be stepped around by signing
 * up with a real address and switching afterwards.
 */
export function guardEmailChange(ctx: SignupGateContext): void {
	if (typeof ctx.body?.newEmail === 'string' && isDisposableEmail(ctx.body.newEmail)) {
		throw new APIError('BAD_REQUEST', { message: DISPOSABLE_MESSAGE });
	}
}

/**
 * The same for one account per mailbox: a move frees the old mailbox for another
 * signup. Called after the password was checked. `guardConfirmedAddress` looks
 * again when the link is followed.
 *
 * True when another account has the mailbox. The caller then answers what
 * better-auth does for a taken address, which is that a mail is on its way.
 */
export async function movesToTakenMailbox(
	ctx: SignupGateContext,
	userId: string
): Promise<boolean> {
	const newEmail = ctx.body?.newEmail;
	// This runs before the endpoint has looked at it, which refuses anything else.
	if (!isAddress(newEmail)) return false;
	// A few a day for one account on one domain: each mails an address there.
	if (!(await domainMoveRateLimiter.consumeKey(`${userId}:${registeredDomain(newEmail)}`))) {
		throw new APIError('TOO_MANY_REQUESTS', {
			message: 'Too many tries to change the email address. Please try again tomorrow.'
		});
	}
	const holder = await accountAtMailbox(newEmail, userId);
	if (holder) tellMailbox(holder, newEmail);
	return !!holder;
}

/** What `confirmEmailChange` needs of better-auth's endpoint context. */
interface EmailChangeContext<C> {
	body?: { currentPassword?: unknown } | null;
	context: {
		password: { checkPassword: (userId: string, ctx: C) => Promise<boolean> };
	};
}

/**
 * Hold an email change to the account's password and to a few an hour.
 *
 * The change is made by a link that needs no session, so whoever starts it has
 * the account once the link is followed, and signing them out afterwards stops
 * nothing. The password is what someone at another person's open session does
 * not have (SEC-014). better-auth's endpoint asks for none and drops the field,
 * so the check is here, called from `hooks.before`. An account without a
 * password is refused: it can set one with a reset.
 *
 * Counted per account because each change mails an address its owner has not
 * confirmed (SEC-024), and before the password so that guesses count.
 */
export async function confirmEmailChange<C extends EmailChangeContext<C>>(
	ctx: C,
	userId: string
): Promise<void> {
	if (!(await emailChangeRateLimiter.consumeKey(userId))) {
		throw new APIError('TOO_MANY_REQUESTS', {
			message: 'Too many tries to change the email address. Please try again later.'
		});
	}
	const password = ctx.body?.currentPassword;
	if (typeof password !== 'string' || !password) {
		throw new APIError('BAD_REQUEST', {
			message: 'Enter your current password to change your email address.'
		});
	}
	await ctx.context.password.checkPassword(userId, { ...ctx, body: { password } });
	// The account's own number first, so that one account leaves the rest some.
	if (
		!(await emailChangeDayRateLimiter.consumeKey(userId)) ||
		!(await emailChangesRateLimiter.consumeKey('all'))
	) {
		throw new APIError('TOO_MANY_REQUESTS', {
			message: 'No more changes of the email address today. Please try again tomorrow.'
		});
	}
}

const PASSWORD_PATHS = new Set([
	'/change-password',
	'/two-factor/enable',
	'/two-factor/disable',
	'/two-factor/get-totp-uri',
	'/two-factor/generate-backup-codes'
]);

/** Whether the endpoint asks a signed-in person for their password. */
export const takesPassword = (path: string | undefined) => PASSWORD_PATHS.has(path ?? '');

/** Refuse a try at the account's password once there were too many. */
export async function countPasswordTry(userId: string): Promise<void> {
	if (await passwordTryRateLimiter.consumeKey(userId)) return;
	throw new APIError('TOO_MANY_REQUESTS', {
		message: 'Too many tries. Please try again later, or reset your password.'
	});
}

/** The requests that end in a mail about two-step sign-in, a few a day for one account. */
export async function countSecondFactorChange(
	path: string | undefined,
	userId: string
): Promise<void> {
	if (path !== '/two-factor/enable' && path !== '/two-factor/disable') return;
	if (await secondFactorChangeRateLimiter.consumeKey(userId)) return;
	throw new APIError('TOO_MANY_REQUESTS', {
		message: 'Two-step sign-in was changed many times today. Please try again tomorrow.'
	});
}

/** What `isOutdatedEmailChange` needs of better-auth's endpoint context. */
interface VerifyEmailContext {
	query?: { token?: unknown } | null;
	context: {
		internalAdapter: {
			findAccounts: (
				userId: string
			) => Promise<{ providerId: string; password?: string | null; updatedAt: Date }[]>;
		};
	};
}

/** What `guardConfirmedAddress` needs of better-auth's endpoint context. */
interface ConfirmContext {
	path?: string;
	query?: Record<string, unknown> | null;
	redirect: (url: string) => Error;
}

/**
 * The last look at an address, when it is confirmed. Called from the user-update
 * database hook, so after everything better-auth asks of the link: a made-up or
 * used one counts for nothing here. Answers the address of a new account, and
 * whether its domain had room for it.
 *
 * - A move to a mailbox that has an account by now, or gets one this moment, is
 *   refused (SEC-025, SEC-087). So is one to a domain that had its number.
 * - A new account past its domain's number is kept, and waits for approval by
 *   hand (SEC-088).
 */
export async function guardConfirmedAddress(
	data: { email?: unknown; emailVerified?: unknown },
	ctx: ConfirmContext | null
): Promise<{ email: string; room: boolean } | undefined> {
	if (ctx?.path !== '/verify-email') return;
	const claims = tokenClaims(ctx.query?.token);
	if (typeof data.email === 'string') {
		const { free } = await claimMailbox(data.email, String(claims?.userId));
		if (!free || !(await domainHasRoom(data.email))) throw linkRefusal(ctx);
		return;
	}
	if (data.emailVerified !== true || typeof claims?.email !== 'string') return;
	return { email: claims.email, room: await domainHasRoom(claims.email) };
}

/** What better-auth answers for a link that is worth nothing. */
function linkRefusal(ctx: ConfirmContext): Error {
	const back = ctx.query?.callbackURL;
	if (typeof back !== 'string' || !back) {
		return new APIError('UNAUTHORIZED', { message: 'Invalid token', code: 'INVALID_TOKEN' });
	}
	return ctx.redirect(`${back}${back.includes('?') ? '&' : '?'}error=INVALID_TOKEN`);
}

/**
 * Whether the link is one that changes an account's address and is off by now,
 * made before the account's password was last set. The link is a signed token
 * that is stored nowhere, so the new password did not cancel it.
 *
 * The signature is not looked at: better-auth does that next, and all this can
 * do is refuse.
 */
export async function isOutdatedEmailChange(ctx: VerifyEmailContext): Promise<boolean> {
	const claims = tokenClaims(ctx.query?.token);
	if (!claims?.updateTo || typeof claims.userId !== 'string') return false;
	const accounts = await ctx.context.internalAdapter.findAccounts(claims.userId);
	const passwordSet = accounts.find((account) => account.password)?.updatedAt;
	if (!passwordSet) return false;
	// `iat` is in whole seconds.
	const madeAt = typeof claims.iat === 'number' ? claims.iat : 0;
	return Math.floor(new Date(passwordSet).getTime() / 1000) > madeAt;
}

/**
 * Whether an account whose address was just confirmed is approved with that,
 * instead of waiting for a person: where the environment says so, and takes
 * sign-ups. Asked at that moment and not when the account is made, or closing
 * registration would leave every account that was made and not yet confirmed
 * approved (SEC-120).
 */
export const approvesOnConfirm = (): boolean => registrationOpen() && autoApproveSignups();

/**
 * The terms columns a new account starts with: the version `guardSignup`
 * already held to the current one, stamped now. Empty for in-process
 * callers, which never saw a form; an invite or a demo account records
 * nothing rather than an acceptance nobody gave. Called from the user-create
 * database hook.
 */
export function signupTermsFields(
	ctx: { path?: string; request?: Request; headers?: Headers | null } | null
): { terms_version: string; terms_accepted_at: Date } | Record<string, never> {
	if (!ctx?.request || ctx.path !== '/sign-up/email') return {};
	const terms = termsVersion();
	if (!terms || ctx.headers?.get('x-terms-version') !== terms) return {};
	return { terms_version: terms, terms_accepted_at: new Date() };
}

/**
 * The same columns for the user better-auth makes up when a signup names an
 * address that has an account already, so its answer reads like any other
 * (SEC-036). It hands over no request, and needs none: only a signup over HTTP
 * gets there, past `guardSignup`, which held it to the current terms.
 */
export function lookalikeSignupFields(): Record<string, unknown> {
	const terms = termsVersion();
	return {
		is_approved: false,
		...(terms ? { terms_version: terms, terms_accepted_at: new Date() } : {})
	};
}
