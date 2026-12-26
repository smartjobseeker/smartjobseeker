/**
 * The apps that ask for access, and how each says what it is.
 *
 * Two ways, and neither leaves a row:
 *
 * - **A client document** (CIMD): the client id is an https address where the
 *   app describes itself. Claude and ChatGPT use this. The host in the id is
 *   real, since the document came from there.
 * - **Registration** (RFC 7591): the app posts its name and redirect addresses
 *   and gets an id back. Claude Code and most editors use this. Registration is
 *   open to anyone by design, and a table that strangers can add rows to needs
 *   limits and a cleanup, so the id IS the registration: the details, signed.
 *   The same trade as `mcp/upload-grants.ts`, for the same reason.
 *
 * A name is only what the app calls itself, whichever way it came. What the
 * consent page puts weight on is where the code will go.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '#lib/tools/get-env.ts';
import { cleanClientText } from '#lib/server/mcp/client-text.ts';
import { clientDocumentUrl, fetchClientDocument } from './client-document';
import { isAllowedRedirectUri } from './redirect-uris';

export interface OAuthClient {
	id: string;
	/** What it calls itself, fit to show. */
	name: string;
	redirectUris: string[];
	/** The host its document came from, or null for a registered app. */
	verifiedHost: string | null;
}

export const CLIENT_ID_PREFIX = 'sjsapp_';
const NAME_MAX = 100;
const UNNAMED = 'An app';
const MAX_REDIRECT_URIS = 10;
/** Everything in a registration together: the id travels in a query string. */
const MAX_REGISTRATION_CHARS = 1500;

function sign(payload: string): string {
	// Its own label, so no other thing signed with this secret reads as an app.
	return createHmac('sha256', getEnv('SJS_AUTH_SECRET'))
		.update(`mcp-oauth-client:${payload}`)
		.digest('base64url');
}

export type Registration =
	| { ok: true; client: OAuthClient }
	| { ok: false; error: 'invalid_redirect_uri' | 'invalid_client_metadata'; message: string };

export function registerClient(body: unknown): Registration {
	const metadata = (typeof body === 'object' && body !== null ? body : {}) as Record<
		string,
		unknown
	>;
	const uris = metadata.redirect_uris;
	if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
		return {
			ok: false,
			error: 'invalid_redirect_uri',
			message: `redirect_uris must list 1 to ${MAX_REDIRECT_URIS} addresses.`
		};
	}
	if (!uris.every(isAllowedRedirectUri)) {
		return {
			ok: false,
			error: 'invalid_redirect_uri',
			message: 'Each redirect URI must be https, or http on localhost or 127.0.0.1.'
		};
	}
	const name = cleanClientText(metadata.client_name, NAME_MAX) ?? UNNAMED;
	const json = JSON.stringify({ n: name, r: uris });
	if (json.length > MAX_REGISTRATION_CHARS) {
		return {
			ok: false,
			error: 'invalid_client_metadata',
			message: 'That registration is too large.'
		};
	}
	const payload = Buffer.from(json).toString('base64url');
	const id = `${CLIENT_ID_PREFIX}${payload}.${sign(payload)}`;
	return { ok: true, client: { id, name, redirectUris: uris, verifiedHost: null } };
}

function readRegisteredClient(id: string): OAuthClient | null {
	const [payload, signature, ...rest] = id.slice(CLIENT_ID_PREFIX.length).split('.');
	if (!payload || !signature || rest.length > 0) return null;
	const given = Buffer.from(signature);
	const expected = Buffer.from(sign(payload));
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
	const { n, r } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
		n: string;
		r: string[];
	};
	return { id, name: n, redirectUris: r, verifiedHost: null };
}

/** What a client document says, or null when it does not describe this id. */
export function readClientDocument(id: string, document: unknown): OAuthClient | null {
	if (typeof document !== 'object' || document === null) return null;
	const { client_id, client_name, redirect_uris } = document as Record<string, unknown>;
	// The document has to claim the address it was found at. Without this any
	// JSON file a site hosts for someone else could speak for that site.
	if (client_id !== id || !Array.isArray(redirect_uris)) return null;
	const name = cleanClientText(client_name, NAME_MAX);
	const redirectUris = redirect_uris.filter(isAllowedRedirectUri);
	if (!name || redirectUris.length === 0) return null;
	return { id, name, redirectUris, verifiedHost: new URL(id).host };
}

/**
 * Documents read in the last few minutes, so opening the consent page and
 * pressing Allow are one fetch. Only good answers are kept.
 */
const CACHE_MS = 5 * 60 * 1000;
const CACHE_MAX = 100;
const cache = new Map<string, { client: OAuthClient; until: number }>();

export async function findClient(id: string, now = Date.now()): Promise<OAuthClient | null> {
	if (id.startsWith(CLIENT_ID_PREFIX)) return readRegisteredClient(id);

	const url = clientDocumentUrl(id);
	if (!url) return null;
	const kept = cache.get(id);
	if (kept && kept.until > now) return kept.client;

	const client = readClientDocument(id, await fetchClientDocument(url));
	cache.delete(id);
	if (client) {
		if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
		cache.set(id, { client, until: now + CACHE_MS });
	}
	return client;
}
