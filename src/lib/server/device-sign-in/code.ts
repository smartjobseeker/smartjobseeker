/**
 * The code between "Allow" on `/connect-device` and a device key in the
 * desktop app.
 *
 * The device key never goes through the browser, where it would stay in the
 * history. The browser carries this code, and the app trades it at
 * `/api/device-sign-in` for the key, together with the PKCE verifier only it
 * has.
 *
 * Signed and single use without a table, the way `mcp/device-enrolment.ts`
 * explains: the key is derived from the code's nonce, and a spent nonce is not
 * traded again. What it leads to is an ordinary
 * device key, listed and revoked on My Devices.
 */

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNotNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { accounts, users } from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { accountBlock } from '#lib/server/auth/account-block.ts';
import { TooManyDevices } from '#lib/server/auth/api-key.ts';
import { createDerivedKey } from '#lib/server/mcp/device-enrolment.ts';
import { verifierMatches } from '#lib/server/mcp/oauth/secrets.ts';

/** The app trades it the moment the browser brings it. */
export const CODE_MAX_AGE_MS = 5 * 60 * 1000;

/** Tells this apart from the other grants signed with the same secret. */
const KIND = 'device-sign-in';

export interface DeviceCode {
	userId: string;
	/** What the device is called on My Devices. */
	name: string;
	challenge: string;
	/** Becomes the device key, through `deviceKeyFor`. */
	nonce: string;
	/** When Allow was pressed, in ms. */
	issued: number;
}

function hmac(payload: string): string {
	return createHmac('sha256', getEnv('SJS_AUTH_SECRET')).update(payload).digest('base64url');
}

export function signDeviceCode(
	grant: Omit<DeviceCode, 'nonce' | 'issued'>,
	nowMs = Date.now()
): string {
	// The name last, since it is the one field that may contain ':'.
	const payload = [KIND, nowMs, grant.userId, randomUUID(), grant.challenge, grant.name].join(':');
	return `${Buffer.from(payload).toString('base64url')}.${hmac(payload)}`;
}

/** What this code allows, or null if it is forged, malformed, stale or another kind. */
export function verifyDeviceCode(code: string, nowMs = Date.now()): DeviceCode | null {
	const [encoded, signature, extra] = code.split('.');
	if (!encoded || !signature || extra !== undefined) return null;

	const payload = Buffer.from(encoded, 'base64url').toString('utf8');
	const given = Buffer.from(signature);
	const made = Buffer.from(hmac(payload));
	if (given.length !== made.length || !timingSafeEqual(given, made)) return null;

	const [kind, issuedRaw, userId, nonce, challenge, ...rest] = payload.split(':');
	const issued = Number(issuedRaw);
	const name = rest.join(':');
	if (kind !== KIND || !userId || !nonce || !challenge || !name) return null;
	if (!Number.isFinite(issued) || issued > nowMs || nowMs - issued > CODE_MAX_AGE_MS) return null;

	return { userId, name, challenge, nonce, issued };
}

export type DeviceKeyResult =
	| { ok: true; id: number; key: string; name: string }
	| { ok: false; status: number; error: string };

const AGAIN = 'Click Sign in in the app again.';

/** Trade a code for a device key, once. */
export async function redeemDeviceCode(
	presented: { code: string; verifier: string },
	nowMs = Date.now()
): Promise<DeviceKeyResult> {
	const grant = verifyDeviceCode(presented.code, nowMs);
	// One answer for both: whoever holds a code without its verifier did not
	// start the sign-in, and need not learn that the code was real.
	if (!grant || !verifierMatches(presented.verifier, grant.challenge)) {
		return { ok: false, status: 401, error: `This sign-in is not valid or has expired. ${AGAIN}` };
	}

	// Minutes can pass since "Allow", and an account suspended in between must
	// not come out of it with a new key.
	const [owner] = await db
		.select({
			is_approved: users.is_approved,
			deletion_requested_at: users.deletion_requested_at,
			suspended_at: users.suspended_at
		})
		.from(users)
		.where(eq(users.id, grant.userId))
		.limit(1);
	if (!owner || accountBlock(owner, false)) {
		return { ok: false, status: 403, error: 'This account cannot connect a device right now.' };
	}

	// A code from before a new password was allowed by whoever had the old one,
	// and is stored nowhere for the reset to end it.
	const [passwordSince] = await db
		.select({ id: accounts.id })
		.from(accounts)
		.where(
			and(
				eq(accounts.userId, grant.userId),
				isNotNull(accounts.password),
				gt(accounts.updatedAt, new Date(grant.issued))
			)
		)
		.limit(1);
	if (passwordSince) {
		return { ok: false, status: 401, error: `This sign-in is not valid or has expired. ${AGAIN}` };
	}

	// Its owner pressed Allow in the app a moment ago, so there is nothing to confirm.
	let created: { id: number; key: string } | null;
	try {
		created = await createDerivedKey(grant, CODE_MAX_AGE_MS, { awaitsConfirmation: false });
	} catch (err) {
		if (err instanceof TooManyDevices) return { ok: false, status: 409, error: err.message };
		throw err;
	}
	if (!created) return { ok: false, status: 409, error: `This sign-in was already used. ${AGAIN}` };
	return { ok: true, id: created.id, key: created.key, name: grant.name };
}
