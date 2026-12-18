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
import { legal_acceptances, users, verifications } from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { isReservedAddress } from '#lib/server/email/reserved-address.ts';
import { claimRequestsFor } from '#lib/server/contacts.ts';
import {
	emailChangeNotice,
	escapeHtml,
	verificationMail
} from '#lib/server/auth/verification-email.ts';
import {
	approvesOnSignup,
	guardEmailChange,
	guardSignup,
	signupTermsFields
} from '#lib/server/auth/signup-gate.ts';
import { userAdditionalFields } from '#lib/server/auth/user-fields.ts';
import {
	secondFactorChangeOn,
	secondFactorNotice,
	withoutTrustDevice
} from '#lib/server/auth/second-factor.ts';
import { trustedProxies } from '#lib/server/net/forwarded-address.ts';

export const auth = betterAuth({
	database: drizzleAdapter(db, { provider: 'pg' }),
	secret: getEnv('SJS_AUTH_SECRET'),
	baseURL: getEnv('SJS_APP_URL_HOST', 'http://localhost:5173'),
	trustedOrigins: getEnv('SJS_TRUSTED_ORIGINS', '')
		.split(',')
		.map((o) => o.trim())
		.filter(Boolean),
	advanced: {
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
			if (ctx.path === '/sign-up/email') await guardSignup(ctx);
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
			}
			if (ctx.path === '/change-email') guardEmailChange(ctx);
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
			'/forget-password': { window: 60, max: 3 },
			'/reset-password': { window: 60, max: 5 },
			'/change-password': { window: 60, max: 5 }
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
		sendVerificationEmail: async ({ user, url }) => {
			const stored = await db.query.users.findFirst({
				where: eq(users.id, user.id),
				columns: { email: true }
			});
			await sendEmail(verificationMail(user, url, stored?.email ?? null));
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
		 * A reset signs every device out. Someone resets a password they have
		 * lost, or one they think somebody else has, and in the second case the
		 * sessions already open were the whole problem: they stayed signed in
		 * for up to a week on the old password's strength.
		 */
		revokeSessionsOnPasswordReset: true,
		sendResetPassword: async ({ user, url }) => {
			await sendEmail({
				to: user.email,
				subject: 'Reset your password',
				html: `
          <h2>Reset your password</h2>
          <p>Click the link below to reset your password:</p>
          <p><a href="${url}">Reset Password</a></p>
          <p>If you didn't request this, you can safely ignore this email.</p>
          <p>This link will expire in 1 hour.</p>
        `,
				type: 'password_reset',
				userId: user.id
			});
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
					}
					const change = secondFactorChangeOn(
						ctx?.path,
						!!(user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled
					);
					if (!change) return;
					await sendEmail(secondFactorNotice(user, change)).catch((err) =>
						console.error('[auth] Failed to send the two-step sign-in notice:', err)
					);
				}
			},
			create: {
				// Where `SJS_REGISTRATION_APPROVAL=auto`, a stranger's signup starts
				// approved; the email verification still stands in front of it.
				// A stranger's signup also records the terms it agreed to.
				before: async (user, ctx) => {
					return {
						data: {
							...user,
							...signupTermsFields(ctx),
							...(approvesOnSignup(ctx) ? { is_approved: true } : {})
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

					// No welcome and no notice to the admin for an address that cannot
					// take mail: a demo copy (see lib/server/demo), a seeded user, a
					// test account. The notice would go to a real inbox for each of
					// them, on every seed run.
					if (isReservedAddress(user.email)) return;

					// Skip welcome/admin emails for invited users (they already got an invite email)
					const invite = await db.query.verifications.findFirst({
						where: eq(verifications.identifier, `invite:${user.email}`)
					});
					if (invite) return;

					const adminEmail = getEnv('SJS_ADMIN_EMAIL', '');
					const appName = 'Smart Job Seeker';

					const approved = user.is_approved === true;

					// Notify the new user
					await sendEmail({
						to: user.email,
						subject: `Welcome to ${appName}`,
						html: approved
							? `
              <h2>Thanks for joining ${appName}!</h2>
              <p>One thing before you're in: <strong>confirm your email address</strong>.
                 We've sent a separate message with the link, and you can sign in
                 once you've clicked it.</p>
            `
							: `
              <h2>Thanks for joining ${appName}!</h2>
              <p>Two things before you're in:</p>
              <ol>
                <li><strong>Confirm your email address</strong> — we've sent a separate
                    message with the link. You can't sign in until you've clicked it.</li>
                <li><strong>Wait for your place.</strong> We're letting people in
                    gradually. You'll get an email the moment your account is activated.</li>
              </ol>
              <p>There's nothing else you need to do.</p>
            `,
						type: 'welcome',
						userId: user.id
					}).catch((err) => console.error('[auth] Failed to send welcome email:', err));

					// Notify admin
					if (adminEmail) {
						await sendEmail({
							to: adminEmail,
							subject: `[${appName}] New signup: ${user.email}`,
							html: `
                <h2>New user signup</h2>
                <p><strong>Name:</strong> ${escapeHtml(user.name || '(not provided)')}</p>
                <p><strong>Email:</strong> ${escapeHtml(user.email)}</p>
                <p>${approved ? 'Approved automatically (SJS_REGISTRATION_APPROVAL=auto).' : 'Log in to the admin panel to approve this user.'}</p>
              `,
							type: 'admin_notification'
						}).catch((err) => console.error('[auth] Failed to send admin notification:', err));
					}
				}
			}
		}
	}
});

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;
