/**
 * The secrets of a connection made by signing in: how they look, how they are
 * stored, and the PKCE check. No database here, so the endpoint can tell one
 * kind of credential from another without loading it.
 *
 * Each kind has a prefix of its own, for the reason `MCP_KEY_PREFIX` gives: a
 * refresh token presented as an access token fails before any lookup. Only the
 * SHA-256 is stored. They are 32 random bytes, so there is nothing to guess and
 * a slow hash would add nothing.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const ACCESS_TOKEN_PREFIX = 'sjsmcpat_';
export const REFRESH_TOKEN_PREFIX = 'sjsmcprt_';
export const CODE_PREFIX = 'sjsmcpac_';

export function newSecret(prefix: string): { value: string; hash: string } {
	const value = `${prefix}${randomBytes(32).toString('hex')}`;
	return { value, hash: hashSecret(value) };
}

export function hashSecret(value: string): string {
	return createHash('sha256').update(value).digest('hex');
}

/** What a code challenge or verifier may hold (RFC 7636, 4.1 and 4.2). */
const PKCE_TEXT = /^[A-Za-z0-9\-._~]{43,128}$/;

export function isCodeChallenge(value: string): boolean {
	return PKCE_TEXT.test(value);
}

/** Whether this verifier is the one the S256 challenge was made from. */
export function verifierMatches(verifier: string, challenge: string): boolean {
	if (!PKCE_TEXT.test(verifier)) return false;
	const made = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
	const kept = Buffer.from(challenge);
	return made.length === kept.length && timingSafeEqual(made, kept);
}
