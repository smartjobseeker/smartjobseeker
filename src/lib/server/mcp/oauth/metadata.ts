/**
 * What an MCP client reads to find out how to sign in.
 *
 * It asks `/api/mcp`, gets a 401 naming the first document here (RFC 9728),
 * which names this same site as its authorization server, whose own document
 * (RFC 8414) lists the endpoints. The addresses have to agree to the letter:
 * a client compares `resource` with the address it was given and `issuer` with
 * the one it asked, and stops at a difference.
 *
 * So they are built from the instance's configured address and not from the
 * request, whose host behind a proxy can be an internal one. An instance that
 * has not said its address gets the request's.
 */

import { siteOrigin } from '#lib/server/site/indexing.ts';

export const MCP_PATH = '/api/mcp';

/** The site's own address, which is also the issuer. */
export function issuerFor(url: URL): string {
	return siteOrigin() || url.origin;
}

export function resourceFor(url: URL): string {
	return `${issuerFor(url)}${MCP_PATH}`;
}

export function protectedResourceMetadata(url: URL) {
	return {
		resource: resourceFor(url),
		authorization_servers: [issuerFor(url)],
		bearer_methods_supported: ['header'],
		resource_name: 'Smart Job Seeker'
	};
}

/**
 * No `scopes_supported`. What an app may do and see is chosen by the person on
 * the consent page, and a list here would make clients ask for all of it.
 */
export function authorizationServerMetadata(url: URL) {
	const issuer = issuerFor(url);
	return {
		issuer,
		authorization_endpoint: `${issuer}/oauth/authorize`,
		token_endpoint: `${issuer}/api/oauth/token`,
		registration_endpoint: `${issuer}/api/oauth/register`,
		revocation_endpoint: `${issuer}/api/oauth/revoke`,
		response_types_supported: ['code'],
		response_modes_supported: ['query'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		code_challenge_methods_supported: ['S256'],
		client_id_metadata_document_supported: true,
		authorization_response_iss_parameter_supported: true
	};
}

/**
 * The `WWW-Authenticate` of a refused call. `invalid_token` only when a token
 * came with it: a first call without one is not a mistake (RFC 6750, 3.1).
 */
export function challengeFor(url: URL, presented: boolean): string {
	const metadata = `${issuerFor(url)}/.well-known/oauth-protected-resource${MCP_PATH}`;
	const error = presented ? ', error="invalid_token"' : '';
	return `Bearer realm="smart-job-seeker"${error}, resource_metadata="${metadata}"`;
}

/**
 * Whether a `resource` parameter (RFC 8707) names this server. A token from
 * here works nowhere else, so this only catches a client that is confused about
 * whom it is asking. The bare site address counts, since some clients send it,
 * and so does a query string (`?tools=per-section`).
 */
export function namesThisServer(resource: string, url: URL): boolean {
	let asked: URL;
	try {
		asked = new URL(resource);
	} catch {
		return false;
	}
	const path = asked.pathname.replace(/\/+$/, '');
	return asked.origin === new URL(issuerFor(url)).origin && (path === '' || path === MCP_PATH);
}

/** Served the same way by each of the well-known routes. */
export function metadataResponse(body: object): Response {
	return new Response(JSON.stringify(body), {
		headers: {
			'content-type': 'application/json',
			'cache-control': 'public, max-age=300',
			// Public facts, read by clients that run in a page as well.
			'access-control-allow-origin': '*'
		}
	});
}
