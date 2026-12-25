/**
 * Two-step sign-in, and the rule that admin rights need it.
 *
 * Any account can turn two-step sign-in on under Settings: after the
 * password, signing in asks for a six-digit code from an authenticator app,
 * or one of ten backup codes. better-auth's two-factor plugin does the work
 * (configured in ./better-auth.ts); this module holds what is ours around it.
 *
 * **An admin or staff flag counts only on an account that has it on.** An
 * admin can open every account, so that account signing in with a password
 * alone made one guessed or reused password the way in to everybody's data.
 * The rule is applied in one place, the request hook, by handing the rest of
 * the app a user without the flags (`withoutUnprotectedRights`). Every check
 * downstream then answers "not an admin" without knowing why: the admin gate,
 * each action's own check, the staff-only detail on ordinary pages, and
 * opening an account as its user. A check that was added later is covered
 * the same way, which a list of guarded routes would not be.
 *
 * What the rule does not do is protect an account before its owner has
 * turned the second step on: whoever holds the password could turn it on
 * themselves. Two things narrow that. The account gets a mail whenever
 * two-step sign-in is turned on, off or reset (`secondFactorNotice`), and
 * turning it off drops the rights in the same request.
 *
 * `SJS_ADMIN_TWO_FACTOR=off` lifts the rule for an instance that wants its
 * admin on a password alone: a self-hosted one on a private network, a local
 * development copy. Two-step sign-in itself stays available there.
 *
 * No request types in here: the worker's type check reaches this module.
 */

import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { sessions, two_factors, users } from '#lib/server/db/schema.ts';
import type { EmailType } from '#lib/server/email/index.ts';
import { escapeHtml, mailHtml } from '#lib/server/email/layout.ts';

/** The page where an account turns two-step sign-in on. */
export const SECOND_FACTOR_SETTINGS_PATH = '/settings#two-step';

/** Whether this instance holds admin and staff rights to two-step sign-in. */
export function rightsNeedSecondFactor(
	raw: string | undefined = process.env.SJS_ADMIN_TWO_FACTOR
): boolean {
	// Only the one spelled-out value turns it off: a typo keeps the rule.
	return (raw ?? '').trim().toLowerCase() !== 'off';
}

interface Flagged {
	is_admin?: boolean | null;
	is_staff?: boolean | null;
	twoFactorEnabled?: boolean | null;
}

/**
 * The user the rest of the app sees: the same one, or one without its admin
 * and staff flags when the account has them and no two-step sign-in.
 *
 * `withheld` says the flags were taken off, so the app can tell the person
 * why their admin pages are gone and where to get them back.
 */
export function withoutUnprotectedRights<U extends Flagged>(
	user: U,
	required: boolean = rightsNeedSecondFactor()
): { user: U; withheld: boolean } {
	if (!required || user.twoFactorEnabled) return { user, withheld: false };
	if (!user.is_admin && !user.is_staff) return { user, withheld: false };
	return { user: { ...user, is_admin: false, is_staff: false }, withheld: true };
}

/**
 * The body of a code check with the request to remember the device taken
 * out, or null when there is nothing to take out.
 *
 * better-auth's plugin can set a cookie that lets a browser skip the second
 * step for 30 days, asked for with one field in the body of the check. The
 * cookie alone is then the second factor: copied off the machine, it signs in
 * with the password from anywhere. A session already lasts a week of use, so
 * the code is rarely asked for as it is. No remembered devices.
 */
export function withoutTrustDevice(ctx: {
	path?: string;
	body?: Record<string, unknown> | null;
}): Record<string, unknown> | null {
	if (!ctx.path?.startsWith('/two-factor/verify-') || !ctx.body?.trustDevice) return null;
	return { ...ctx.body, trustDevice: false };
}

export type SecondFactorChange = 'on' | 'off' | 'reset';

/**
 * Which change a write to a user row on this path was, or null when it was
 * not one to two-step sign-in.
 *
 * The plugin writes `twoFactorEnabled` on two paths and nowhere else: when a
 * first code proves the app is set up, and when the account turns it off. A
 * sign-in's own code check goes through the first path too and writes
 * nothing, so it never gets here.
 */
export function secondFactorChangeOn(
	path: string | undefined,
	enabled: boolean
): Exclude<SecondFactorChange, 'reset'> | null {
	if (path === '/two-factor/verify-totp' && enabled) return 'on';
	if (path === '/two-factor/disable' && !enabled) return 'off';
	return null;
}

export interface SecondFactorMail {
	to: string;
	subject: string;
	html: string;
	type: EmailType;
	userId: string;
}

/**
 * The mail an account gets when its two-step sign-in changes. It carries no
 * link: it says what happened and what to do if it was not them.
 */
export function secondFactorNotice(
	user: { id: string; email: string },
	change: SecondFactorChange
): SecondFactorMail {
	const address = escapeHtml(user.email);
	const notYou =
		'<p>If this was not you, someone else has your password. Sign in, change it under Settings, which signs every other device out, and write to us.</p>';

	const texts: Record<SecondFactorChange, { subject: string; title: string; body: string }> = {
		on: {
			subject: 'Two-step sign-in is now on',
			title: 'Two-step sign-in is on',
			body: `<p>Signing in to the account of <strong>${address}</strong> now asks for a code from your authenticator app after the password.</p>
          <p>Keep your backup codes somewhere safe. Each one works once, for when the app is not at hand.</p>
          ${notYou}`
		},
		off: {
			subject: 'Two-step sign-in was turned off',
			title: 'Two-step sign-in is off',
			body: `<p>Signing in to the account of <strong>${address}</strong> asks for the password alone again. You can turn two-step sign-in back on under Settings.</p>
          ${notYou}`
		},
		reset: {
			subject: 'Two-step sign-in was reset',
			title: 'Two-step sign-in was reset',
			body: `<p>We have turned two-step sign-in off for the account of <strong>${address}</strong> and signed it out everywhere. We do that when someone has lost their authenticator app and their backup codes, and when a change on our side makes the codes we had stored unusable.</p>
          <p>Sign in with your password and turn it on again under Settings. Your old backup codes no longer work.</p>
          <p>If you did not expect this, write to us at once.</p>`
		}
	};

	const { subject, title, body } = texts[change];
	return {
		to: user.email,
		subject,
		html: mailHtml({ title, body }),
		type: 'security_notice',
		userId: user.id
	};
}

/**
 * Take two-step sign-in off an account without its password or a code: the
 * way back in for someone who has lost both the app and the backup codes.
 *
 * Deletes the secret, clears the flag and signs the account out everywhere,
 * since the reason for a reset can also be that someone else got in. The
 * caller decides whether this is allowed and tells the account
 * (`secondFactorNotice(user, 'reset')`).
 *
 * Returns whether there was anything to take off.
 */
export async function resetSecondFactor(userId: string): Promise<boolean> {
	const removed = await db.delete(two_factors).where(eq(two_factors.userId, userId));
	const cleared = await db
		.update(users)
		.set({ twoFactorEnabled: false, updatedAt: new Date() })
		.where(and(eq(users.id, userId), eq(users.twoFactorEnabled, true)));
	// Either alone counts: a secret asked for and never confirmed has a row and
	// no flag yet.
	const had = (removed.rowCount ?? 0) > 0 || (cleared.rowCount ?? 0) > 0;
	if (had) await db.delete(sessions).where(eq(sessions.userId, userId));
	return had;
}
