/**
 * Better Auth Configuration
 *
 * Sets up email/password authentication with Drizzle adapter.
 */

import { betterAuth } from 'better-auth';
import { redisAuthRateLimitStorage } from '#lib/server/middleware/redis-rate-limit.ts';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { legal_acceptances, users } from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { appLink, instanceName } from '#lib/server/email/layout.ts';
import { passwordResetMail, signupNotice, welcomeMail } from '#lib/server/auth/account-emails.ts';
import { isReservedAddress } from '#lib/server/email/reserved-address.ts';
import { claimRequestsFor } from '#lib/server/contacts.ts';
import { heldInviteFrom, inviterIsAdmin, shareHeldInvite } from '#lib/server/device-shares.ts';
import { dropDevices, revokeKeys } from '#lib/server/account/revoke-keys.ts';
import { emailChangeNotice, verificationMail } from '#lib/server/auth/verification-email.ts';
import { signupMailHeld } from '#lib/server/auth/signup-mail.ts';
import { confirmPath, tokenClaims } from '#lib/server/auth/confirm-link.ts';
import {
	requireResendRoom,
	requireResetRoom,
	sendWithinResends,
	sendWithinResets
} from '#lib/server/auth/signup-room.ts';
import { registrationOpen } from '#lib/server/auth/registration.ts';
import { CONFIRM_HEADER, CONFIRMED_URL_HEADER, WRONG_SIGN_IN } from '#lib/confirm-address.ts';
import {
	approvesOnConfirm,
	confirmEmailChange,
	countPasswordTry,
	countSecondFactorChange,
	guardEmailChange,
	guardConfirmedAddress,
	guardSignup,
	guardUserFields,
	isOutdatedEmailChange,
	lookalikeSignupFields,
	movesToTakenMailbox,
	refuseSecondAccount,
	signupTermsFields,
	takesPassword,
	tellMailbox
} from '#lib/server/auth/signup-gate.ts';
import { userAdditionalFields } from '#lib/server/auth/user-fields.ts';
import {
	secondFactorChangeOn,
	secondFactorNotice,
	withoutTrustDevice
} from '#lib/server/auth/second-factor.ts';
import { trustedProxies } from '#lib/server/net/forwarded-address.ts';

/**
 * The welcome to an account whose address was just confirmed, and the note to the
 * admin that it exists. Not when it is made: a sign-up sends one mail, to an
 * address nobody has confirmed (SEC-110).
 */
async function sendWelcome(user: {
	id: string;
	email: string;
	name: string;
	is_approved?: boolean | null;
}): Promise<void> {
	// Not for an address that cannot take mail: a seeded user, a test account. The
	// note would go to a real inbox for each of them, on every seed run.
	if (isReservedAddress(user.email)) return;
	const approved = user.is_approved === true;
	await sendEmail(welcomeMail(user, approved)).catch((err) =>
		console.error('[auth] Failed to send welcome email:', err)
	);

	const adminEmail = getEnv('SJS_ADMIN_EMAIL', '');
	if (adminEmail) {
		await sendEmail(
			signupNotice(user, { to: adminEmail, instance: instanceName(), approved })
		).catch((err) => console.error('[auth] Failed to send admin notification:', err));
	}
}

/**
 * Whether a new account is approved now that its address is confirmed; undefined
 * leaves it as it is. Past its mail domain's number for the day it waits for a
 * person, whatever approved it before.
 */
async function approvalOnConfirm(email: string, room: boolean): Promise<boolean | undefined> {
	const user = await db.query.users.findFirst({ where: eq(users.email, email) });
	if (!user || user.is_staff || user.is_admin) return undefined;
	if (!room) return false;
	if (approvesOnConfirm()) return true;
	// A device invite is its sender's word for the person, which counts as long as
	// it could make an account at all (`/invite/[token]`).
	const inviter = await heldInviteFrom(user.id);
	if (inviter && (registrationOpen() || (await inviterIsAdmin(inviter)))) return true;
	return undefined;
}

/** What `guardUnconfirmed` needs of better-auth's endpoint context. */
interface SignInContext {
	request?: Request;
	headers?: Headers | null;
	body?: { email?: unknown; password?: unknown } | null;
	context: {
		password: { verify: (data: { hash: string; password: string }) => Promise<boolean> };
		internalAdapter: {
			findUserByEmail: (
				email: string,
				options: { includeAccounts: boolean }
			) => Promise<{
				user: { emailVerified: boolean };
				accounts: { providerId: string; password?: string | null }[];
			} | null>;
		};
	};
}

/** better-auth refuses a longer password itself, for any address alike. */
const MAX_PASSWORD_LENGTH = 128;

/** Exactly what better-auth answers to a wrong password or an address it doesn't know. */
const wrongSignIn = () =>
	new APIError('UNAUTHORIZED', { code: WRONG_SIGN_IN, message: 'Invalid email or password' });

/**
 * A sign-in to an account whose address is not confirmed yet.
 *
 * From the page its link opens it confirms the address: by someone who has both
 * the mail and the password (confirm-link.ts), and the sign-in goes on. Any other
 * is answered like a wrong password, also when the password was right. Whoever
 * signed up with a password could otherwise sign in with it and read from the
 * answer whether the address had an account before (SEC-133). A right password
 * has a new link mailed, which only the mailbox sees.
 *
 * It ends here for a wrong password too, so that every refusal takes the time of
 * one password check, as it does for an address with a confirmed account or none.
 */
async function guardUnconfirmed(ctx: SignInContext): Promise<void> {
	const { email, password } = ctx.body ?? {};
	if (typeof email !== 'string' || typeof password !== 'string') return;
	if (password.length > MAX_PASSWORD_LENGTH) return;

	const address = email.toLowerCase();
	const found = await ctx.context.internalAdapter.findUserByEmail(address, {
		includeAccounts: true
	});
	const hash = found?.accounts.find((account) => account.providerId === 'credential')?.password;
	if (!hash || found?.user.emailVerified) return;
	if (!(await ctx.context.password.verify({ hash, password }))) throw wrongSignIn();
	if (await confirmWith(ctx.headers?.get(CONFIRM_HEADER), address)) return;

	// Not waited for, like all mail (`backgroundTasks` below).
	void auth.api
		.sendVerificationEmail({
			body: { email: address, callbackURL: ctx.headers?.get(CONFIRMED_URL_HEADER) ?? '/login' },
			request: ctx.request,
			// Without the cookie: a session of another account would refuse it.
			headers: new Headers()
		})
		.catch((err) => console.error('[auth] Failed to send a new confirmation link:', err));
	throw wrongSignIn();
}

/** Confirm an address with the token of its link. False when that is not worth anything (any more). */
async function confirmWith(token: string | null | undefined, address: string): Promise<boolean> {
	const claims = tokenClaims(token);
	if (!token || !claims || claims.updateTo || claims.email !== address) return false;
	try {
		await auth.api.verifyEmail({ query: { token } });
		return true;
	} catch (err) {
		// A link that ran out or was made up. Anything else is a fault of ours.
		if (!(err instanceof APIError)) throw err;
		return false;
	}
}

export const auth = betterAuth({
	database: drizzleAdapter(db, { provider: 'pg' }),
	secret: getEnv('SJS_AUTH_SECRET'),
	baseURL: getEnv('SJS_APP_URL_HOST', 'http://localhost:5173'),
	trustedOrigins: getEnv('SJS_TRUSTED_ORIGINS', '')
		.split(',')
		.map((o) => o.trim())
		.filter(Boolean),
	advanced: {
		/**
		 * Mail goes out after the answer, not before it: a request that waits for
		 * a mail only when the address has an account tells the two apart by its
		 * time (SEC-036). This process lives on, so nothing has to hold the task,
		 * and better-auth writes a failure to the log itself.
		 */
		backgroundTasks: { handler: () => {} },
		useSecureCookies:
			getEnv('SJS_APP_URL_HOST', '').startsWith('https://') && !getEnv('SJS_TRUSTED_ORIGINS', ''),
		ipAddress: {
			/**
			 * Rate limiting buckets per client IP, resolved from X-Forwarded-For.
			 * With no trustedProxies set, better-auth accepts the header ONLY when
			 * it holds exactly one entry (getIPFromHeader: `if (forwardedIps.length
			 * !== 1) return null`) — and Caddy *appends* to whatever the client
			 * sent. So anyone who supplies their own X-Forwarded-For produces two
			 * entries, the IP resolves to null, and every request on the server
			 * collapses into one shared bucket: the limit stops being per-attacker
			 * and one client can exhaust it for everybody.
			 *
			 * With trustedProxies set, better-auth walks the header right-to-left,
			 * skipping trusted hops and returning the first address it does not
			 * trust — the one Caddy actually observed. Spoofed entries sit to the
			 * LEFT of that and are ignored.
			 *
			 * Defaults cover a Caddy on the same host proxying into Docker. Override
			 * per environment when the topology differs (e.g. a CDN in front). The
			 * list is read in net/forwarded-address, which resolves the address
			 * for the record of admin access the same way.
			 */
			trustedProxies: trustedProxies()
		}
	},

	/**
	 * It tells a session whether a password is right, a hundred times in ten
	 * seconds, and nothing here asks it. The password is what stands between
	 * somebody at an open session and the account (SEC-014).
	 */
	disabledPaths: ['/verify-password'],

	/**
	 * Rate limiting is enabled by better-auth only when NODE_ENV=production
	 * (create-context: `enabled: options.rateLimit?.enabled ?? isProduction`),
	 * which the production compose sets. The global default of 100 requests per
	 * 10s is fine for session/token traffic but far too loose for the endpoints
	 * that accept a password or send mail, so those get their own buckets.
	 *
	 * Counters live in Redis (`redisAuthRateLimitStorage`), so they survive a
	 * deploy and are shared between app processes. A Redis that cannot answer
	 * falls back to a per-process window, never to no limit and never to a
	 * refused sign-in.
	 */
	/**
	 * Signup is gated on the endpoint, not the page, and in-process callers are
	 * exempt. Both decisions and the reasoning behind them live in
	 * `signup-gate.ts`.
	 */
	hooks: {
		before: createAuthMiddleware(async (ctx) => {
			if (ctx.path === '/sign-up/email' || ctx.path === '/update-user') {
				guardUserFields(ctx.body);
			}
			if (ctx.path === '/sign-up/email') await guardSignup(ctx);
			if (ctx.path === '/sign-in/email') await guardUnconfirmed(ctx);
			if (ctx.path === '/send-verification-email' && ctx.request) await requireResendRoom();
			if (ctx.path === '/request-password-reset' && ctx.request) await requireResetRoom();
			// The link itself confirms nothing: it goes to the page where somebody
			// signs in to do that. Our mails name that page; this is for the rest.
			if (ctx.path === '/verify-email' && ctx.request) {
				throw ctx.redirect(confirmPath(String(ctx.query?.token ?? ''), ctx.query?.callbackURL));
			}
			// A demo account is a throwaway copy behind a link that expires. With
			// an address and a password of the visitor's own it would be an account
			// they could come back to by signing in, past the link. Two-step
			// sign-in belongs to the same list: the link signs a visitor in with
			// the copy's password alone (demo/session.ts), and could not once a
			// second step stood behind it.
			if (
				ctx.path === '/change-email' ||
				ctx.path === '/change-password' ||
				ctx.path === '/two-factor/enable'
			) {
				const session = await getSessionFromCtx(ctx);
				if ((session?.user as { is_demo?: boolean } | undefined)?.is_demo) {
					throw new APIError('FORBIDDEN', {
						message: "A demo account's sign-in details cannot be changed."
					});
				}
				if (ctx.path === '/change-email') {
					guardEmailChange(ctx);
					if (session) {
						await confirmEmailChange(ctx, session.user.id);
						if (await movesToTakenMailbox(ctx, session.user.id)) return ctx.json({ status: true });
					}
				}
			}
			// The other requests that take the password, counted per account so that
			// an open session is no way to guess it.
			if (ctx.request && takesPassword(ctx.path)) {
				const session = await getSessionFromCtx(ctx);
				if (session) {
					await countPasswordTry(session.user.id);
					await countSecondFactorChange(ctx.path, session.user.id);
				}
			}
			// A change of address asked for before the password was changed is off:
			// that is what the notice to the old address says to do (SEC-014).
			if (ctx.path === '/verify-email' && (await isOutdatedEmailChange(ctx))) {
				return { context: { ...ctx, query: { ...ctx.query, token: 'outdated' } } };
			}
			// No remembered devices: a code check never sets the cookie that would
			// let a browser skip the second step (second-factor.ts says why).
			const untrusting = withoutTrustDevice(ctx);
			if (untrusting) return { context: { ...ctx, body: untrusting } };
			// A new password signs the other devices out, whatever the request
			// said: the option is the caller's to send, and the one caller with a
			// reason to send `false` is someone on a session they should not have.
			if (ctx.path === '/change-password' && ctx.body) {
				return { context: { ...ctx, body: { ...ctx.body, revokeOtherSessions: true } } };
			}
		})
	},

	/**
	 * Two-step sign-in: a code from an authenticator app after the password,
	 * with ten backup codes, for any account that turns it on under Settings.
	 * An admin or staff flag counts only on an account that has it on
	 * (./second-factor.ts).
	 *
	 * Codes by mail are deliberately not offered (`otpOptions` is unset, and
	 * the plugin then refuses that method): the mailbox already resets the
	 * password, so a code sent there would make it both steps.
	 *
	 * The plugin limits its own endpoints (three requests in ten seconds), ends
	 * a sign-in after five wrong codes and locks the second step for fifteen
	 * minutes after ten in a row. Those are its defaults and are left alone.
	 */
	plugins: [twoFactor({ issuer: 'Smart Job Seeker', twoFactorTable: 'two_factors' })],

	rateLimit: {
		customStorage: redisAuthRateLimitStorage,
		customRules: {
			'/sign-in/email': { window: 60, max: 10 },
			'/sign-up/email': { window: 60, max: 5 },
			'/send-verification-email': { window: 60, max: 3 },
			'/request-password-reset': { window: 60, max: 3 },
			'/reset-password': { window: 60, max: 5 },
			'/change-password': { window: 60, max: 5 },
			'/change-email': { window: 60, max: 5 }
		}
	},

	user: {
		modelName: 'users',
		/**
		 * The new address gets its mail from emailVerification.sendVerificationEmail
		 * (below), which tells a change from a signup verification, and the change
		 * lands when that link is followed.
		 *
		 * This used to set sendChangeEmailVerification, with a mail of its own.
		 * better-auth has since dropped that option (1.7.5 has no trace of it), so
		 * nothing called it, and because betterAuth() infers its options
		 * generically the unknown key raised no error: only three implicit-anys in
		 * the svelte-check backlog. Its successor, sendChangeEmailConfirmation, is
		 * not a rename. It mails the OLD address to approve the change before the
		 * new one is verified, which is a different flow, not adopted here.
		 */
		changeEmail: {
			enabled: true
		},
		additionalFields: userAdditionalFields
	},
	account: { modelName: 'accounts' },
	verification: { modelName: 'verifications' },

	emailVerification: {
		// Both signup verification and an email change arrive here; the stored
		// address is what tells them apart. See verification-email.ts.
		sendVerificationEmail: async ({ user, url, token }, request) => {
			// An invite that was taken up proved the mailbox already (signup-mail.ts).
			if (signupMailHeld()) return;
			const stored = await db.query.users.findFirst({
				where: eq(users.id, user.id),
				columns: { email: true }
			});
			const link = appLink(confirmPath(token, new URL(url).searchParams.get('callbackURL')));
			const send = () => sendEmail(verificationMail(user, link, stored?.email ?? null));
			// Anyone can ask for another link, without a session, by asking or by signing
			// in to an account that is not confirmed (`guardUnconfirmed`).
			const again =
				request &&
				/\/(send-verification-email|sign-in\/email)$/.test(new URL(request.url).pathname);
			await (again ? sendWithinResends(send) : send());
			// And a word to the address being left, which otherwise hears nothing.
			const notice = emailChangeNotice(user, stored?.email ?? null);
			if (notice) {
				await sendEmail(notice).catch((err) =>
					console.error('[auth] Failed to send the email change notice:', err)
				);
			}
		}
	},

	emailAndPassword: {
		enabled: true,
		minPasswordLength: 8,
		/**
		 * A verification mail was always sent; nothing ever required it, so an
		 * address nobody could receive at signed in fine. That was survivable
		 * while registration was invite-only and every account had been approved
		 * by hand — it is not once anyone can sign up.
		 *
		 * Existing accounts predate the flag: backfill them with
		 * `scripts/backfill-email-verified.ts` before deploying this, or they
		 * are locked out of their own data. Admins can also verify a single
		 * address by hand from /admin/users/[id].
		 */
		requireEmailVerification: true,
		/**
		 * What a signup with a taken address answers. better-auth builds a user
		 * that looks new; it does not know the columns our create hook sets, and
		 * without them the answer said the address was taken (SEC-036).
		 */
		customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
			...coreFields,
			...additionalFields,
			...lookalikeSignupFields(),
			id
		}),
		/** The answer above says nothing, so the mailbox hears why no link came. */
		onExistingUserSignUp: async ({ user }) => tellMailbox(user, user.email),
		/**
		 * A reset signs every device out. Someone resets a password they have
		 * lost, or one they think somebody else has, and in the second case the
		 * sessions already open were the whole problem: they stayed signed in
		 * for up to a week on the old password's strength.
		 */
		revokeSessionsOnPasswordReset: true,
		/**
		 * And takes its device and app keys away: each was made by somebody with
		 * the old password, and works without a session (SEC-111).
		 */
		onPasswordReset: async ({ user }) => {
			const devices = await revokeKeys(user.id);
			void dropDevices(devices);
		},
		// Straight to the page. better-auth's own link goes on to whatever page the
		// request for the mail named, and anyone can send that (SEC-123).
		sendResetPassword: async ({ user, token }) => {
			const link = appLink(`/reset-password?token=${encodeURIComponent(token)}`);
			await sendWithinResets(() => sendEmail(passwordResetMail(user, link)));
		}
	},

	session: {
		modelName: 'sessions',
		expiresIn: 60 * 60 * 24 * 7, // 7 days
		updateAge: 60 * 60 * 24 // Update session age daily
	},

	databaseHooks: {
		user: {
			update: {
				before: async (data, ctx) => {
					const confirmed = await guardConfirmedAddress(data, ctx);
					if (!confirmed) return;
					const is_approved = await approvalOnConfirm(confirmed.email, confirmed.room);
					if (is_approved !== undefined) return { data: { is_approved } };
				},
				// Tell the account when its two-step sign-in is turned on or off, so
				// that neither happens without its owner hearing of it.
				after: async (user, ctx) => {
					// Contact requests sent to this address before it had an account are
					// its own once it is verified (lib/server/contacts.ts). Opening the
					// contacts page claims them too, for an address verified any other way.
					if (
						ctx?.path === '/verify-email' &&
						(user as { emailVerified?: boolean }).emailVerified
					) {
						await claimRequestsFor(user.id).catch((err) =>
							console.error('[auth] Failed to hand over waiting contact requests:', err)
						);
						// A new account's first confirmation, and not a change of address.
						if (!tokenClaims(ctx.query?.token)?.updateTo) {
							await shareHeldInvite(user.id).catch((err) =>
								console.error('[auth] Failed to share the device of an invite:', err)
							);
							void sendWelcome(user).catch((err) =>
								console.error('[auth] Failed to send the signup mails:', err)
							);
						}
					}
					const change = secondFactorChangeOn(
						ctx?.path,
						!!(user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled
					);
					if (!change) return;
					// A session opened with the password alone is what the second step is
					// there to refuse, so turning it on ends them all (SEC-038). The
					// browser that did it gets a new session from the plugin right after.
					if (change === 'on') await ctx?.context.internalAdapter.deleteUserSessions(user.id);
					await sendEmail(secondFactorNotice(user, change)).catch((err) =>
						console.error('[auth] Failed to send the two-step sign-in notice:', err)
					);
				}
			},
			create: {
				// A stranger's signup records the terms it agreed to. It is approved, if
				// at all, when its address is confirmed (`approvalOnConfirm`).
				before: async (user, ctx) => {
					await refuseSecondAccount(user.email, ctx);
					return {
						data: {
							...user,
							...signupTermsFields(ctx)
						}
					};
				},
				after: async (user) => {
					// The log row beside the column, so a later re-acceptance adds to
					// the history instead of replacing it.
					const { terms_version, terms_accepted_at } = user as {
						terms_version?: string | null;
						terms_accepted_at?: Date | null;
					};
					if (terms_version) {
						await db.insert(legal_acceptances).values({
							user_id: user.id,
							document: 'terms',
							version: terms_version,
							accepted_at: terms_accepted_at ?? new Date()
						});
					}
				}
			}
		}
	}
});

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;
