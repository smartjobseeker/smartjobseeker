/**
 * A one-time token an agent hands a new device, which the device trades for
 * its own device key.
 *
 * ## Why not hand the agent a device key
 *
 * `set_up_browser` is how an agent sets up the user's browser device for them:
 * it gets the command to run and runs it. Whatever the tool returns is part of
 * the conversation, and the conversation is stored by the client's provider. A
 * device key does not expire, so one returned there would sit in someone else's
 * logs for as long as the device runs.
 *
 * So the agent gets this token instead, and the device, on its first start,
 * trades it at `/api/mcp/device-enrol` for a key that never passes through the
 * model. The token is dead an hour later, or as soon as it is used.
 *
 * ## Signed, like the upload links
 *
 * The same stateless grant `upload-grants.ts` signs, under the same
 * `SJS_AUTH_SECRET`, for its reasons: no table, no cleanup job. Its payload
 * starts with `device`, so no upload verifier accepts it, nor this one theirs.
 *
 * ## Single use, without a table
 *
 * The token carries a random nonce, and the device key it makes is DERIVED
 * from that nonce rather than drawn at random. A second trade of the same token
 * derives the same key, whose hash `api_keys` already holds under a unique
 * index, and the insert is refused. Spending the token is the key existing.
 *
 * The cost of deriving is that whoever holds both `SJS_AUTH_SECRET` and a
 * token can compute the key. That secret already signs every session cookie,
 * so its holder can be anyone they like here; it adds nothing to lose.
 *
 * ## The MCP key is asked again
 *
 * The token names the MCP key it was issued to, and the trade looks that key
 * up again, as an upload does: revoking the key, letting it expire or
 * narrowing it to `read` closes its tokens too. An MCP key still never
 * authenticates a device (see `keys.ts`): it can cause one device key to be
 * made, once, and the device shows on My Devices like any other.
 */

/*
 * ## Why a propose key may do it
 *
 * A propose key's changes wait for the user's approval in the app. Setting up a
 * device needs none there, because it has one already: nothing happens until
 * the agent's command runs on the user's own machine, which the user approves
 * where it runs. The key it leads to is listed on My Devices and revoked there.
 * A read key may not: it was given to an agent meant to change nothing.
 */

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getEnv } from '#lib/tools/get-env.ts';
import { API_KEY_PREFIX, insertApiKey } from '#lib/server/auth/api-key.ts';
import { verifyMcpKeyById } from './keys.ts';

/**
 * Longer than an upload link's fifteen minutes. The token is spent when the
 * container first starts, after its image is pulled, and the image is over a
 * gigabyte: on a slow line or a small NAS that alone can take a while.
 */
export const ENROL_MAX_AGE_MS = 60 * 60 * 1000;

/** The longest device name kept, the width of `api_keys.name`. */
export const DEVICE_NAME_MAX = 255;

const DEVICE_GRANT = 'device';

function hmac(payload: string): string {
	return createHmac('sha256', getEnv('SJS_AUTH_SECRET')).update(payload).digest('base64url');
}

export interface EnrolGrant {
	/** The MCP key it was issued to, checked again at the trade. */
	keyId: number;
	userId: string;
	/** What the device is called on My Devices. */
	name: string;
	/** Becomes the device key, through `deviceKeyFor`. */
	nonce: string;
}

/** A fresh token for a device named `name`, on behalf of MCP key `keyId`. */
export function signEnrolGrant(
	grant: Omit<EnrolGrant, 'nonce'> & { nonce?: string },
	nowMs = Date.now()
): string {
	const nonce = grant.nonce ?? randomUUID();
	// The name last, since it is the one field that may contain ':'.
	const payload = [DEVICE_GRANT, nowMs, grant.keyId, grant.userId, nonce, grant.name].join(':');
	return `${Buffer.from(payload).toString('base64url')}.${hmac(payload)}`;
}

/** The grant this token carries, or null if it is forged, malformed, stale or another kind. */
export function verifyEnrolGrant(token: string, nowMs = Date.now()): EnrolGrant | null {
	const [encoded, signature, extra] = token.split('.');
	if (!encoded || !signature || extra !== undefined) return null;

	let payload: string;
	try {
		payload = Buffer.from(encoded, 'base64url').toString('utf8');
	} catch {
		return null;
	}

	const a = Buffer.from(signature);
	const b = Buffer.from(hmac(payload));
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

	const parts = payload.split(':');
	if (parts.length < 6 || parts[0] !== DEVICE_GRANT) return null;
	const issued = Number(parts[1]);
	const keyId = Number(parts[2]);
	const userId = parts[3];
	const nonce = parts[4];
	const name = parts.slice(5).join(':');

	if (!Number.isFinite(issued) || nowMs - issued > ENROL_MAX_AGE_MS || issued > nowMs) return null;
	if (!Number.isInteger(keyId) || !userId) return null;
	if (!/^[0-9a-f-]{36}$/.test(nonce ?? '') || !name) return null;

	return { keyId, userId, name, nonce };
}

/**
 * The device key a token's nonce makes: `sjs_` and 64 hex characters, the
 * same shape `generateApiKey` draws, so neither verifier can tell them apart.
 */
export function deviceKeyFor(nonce: string): string {
	const hex = createHmac('sha256', getEnv('SJS_AUTH_SECRET'))
		.update(`device-key:${nonce}`)
		.digest('hex');
	return `${API_KEY_PREFIX}${hex}`;
}

export type Redeemed =
	| { ok: true; apiKeyId: number; key: string; name: string }
	| { ok: false; status: number; error: string };

export function isUniqueViolation(err: unknown): boolean {
	const e = err as { code?: string; cause?: { code?: string } } | null;
	return e?.code === '23505' || e?.cause?.code === '23505';
}

/** Trade a token for a device key, once. */
export async function redeemEnrolToken(token: string, nowMs = Date.now()): Promise<Redeemed> {
	const grant = verifyEnrolGrant(token, nowMs);
	if (!grant) {
		return {
			ok: false,
			status: 401,
			error:
				'This enrolment token is not valid or has expired (they last an hour). ' +
				'Ask your agent for a new one, or make a device key on the My Devices page.'
		};
	}

	const key = await verifyMcpKeyById(grant.keyId);
	if (!key || key.userId !== grant.userId) {
		return {
			ok: false,
			status: 403,
			error:
				'The connected app that issued this token no longer works, so neither does the ' +
				'token. Check it on the Connected Apps page.'
		};
	}
	if (key.scope === 'read') {
		return {
			ok: false,
			status: 403,
			error: 'The connected app that issued this token can no longer set up devices.'
		};
	}

	try {
		const created = await insertApiKey(grant.userId, grant.name, deviceKeyFor(grant.nonce));
		return { ok: true, apiKeyId: created.id, key: created.key, name: grant.name };
	} catch (err) {
		if (isUniqueViolation(err)) {
			return {
				ok: false,
				status: 409,
				error:
					'This enrolment token was already used. A device that lost the key it was ' +
					'given needs a new token, or the key from the My Devices page.'
			};
		}
		throw err;
	}
}
