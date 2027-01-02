/**
 * The link that confirms an address, and who may use it.
 *
 * better-auth's own link confirms as soon as it is opened, by anyone: a mail
 * filter that opens every link does it too, and so does somebody who finds the
 * mail of an account that a stranger made on their address (SEC-111). So the
 * link in the mail opens a page, and the address is confirmed by someone who is
 * signed in to that account:
 *
 * - a new account on the sign-in form, which sends the token along with the
 *   password (`guardUnconfirmed` in better-auth.ts);
 * - a change of address in Settings, with a button.
 */

import { eq } from 'drizzle-orm';
import { verifyJWT } from 'better-auth/crypto';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { safeRedirectPath } from '#lib/feature-teasers.ts';

/** What a link's token says. Nobody has looked at its signature here. */
export function tokenClaims(token: unknown): Record<string, unknown> | null {
	if (typeof token !== 'string') return null;
	try {
		return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
	} catch {
		return null;
	}
}

/**
 * The page a token is used on. `callbackURL` is what the request for the mail
 * named as the page to go to afterwards. Anyone can send that request, so all it
 * may choose is a path for after the sign-in.
 */
export function confirmPath(token: string, callbackURL?: string | null): string {
	if (tokenClaims(token)?.updateTo) return `/settings?confirm-email=${encodeURIComponent(token)}`;
	const base = 'http://localhost';
	const target = callbackURL && URL.canParse(callbackURL, base) ? callbackURL : '/';
	const wanted = safeRedirectPath(new URL(target, base).searchParams.get('redirect'));
	return (
		`/login?confirm=${encodeURIComponent(token)}` +
		(wanted ? `&redirect=${encodeURIComponent(wanted)}` : '')
	);
}

/** The claims of a token that is ours and still good, with the account it is for. */
async function openToken(token: string | null) {
	if (!token) return null;
	const claims = await verifyJWT<{ email?: string; updateTo?: string; userId?: string }>(
		token,
		getEnv('SJS_AUTH_SECRET') as string
	);
	if (!claims?.userId) return null;
	const user = await db.query.users.findFirst({
		where: eq(users.id, claims.userId),
		columns: { id: true, email: true, emailVerified: true }
	});
	// An address that changed since makes the link one for another address.
	if (!user || user.email.toLowerCase() !== claims.email?.toLowerCase()) return null;
	return { user, updateTo: claims.updateTo ?? null };
}

/** The address a new account's link would confirm, or null when it is worth nothing (any more). */
export async function addressToConfirm(token: string | null): Promise<string | null> {
	const open = await openToken(token);
	return open && !open.updateTo && !open.user.emailVerified ? open.user.email : null;
}

/** The address a link would move an account to, and which account. */
export async function addressToChangeTo(
	token: string | null
): Promise<{ userId: string; newEmail: string } | null> {
	const open = await openToken(token);
	return open?.updateTo ? { userId: open.user.id, newEmail: open.updateTo } : null;
}
