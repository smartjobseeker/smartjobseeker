/**
 * POST /api/oauth/register: an app introduces itself (RFC 7591).
 *
 * Open to anyone, and it gives nothing away: an id says what an app calls
 * itself and where it may be sent, and access still takes a person pressing
 * Allow. Nothing is stored (`mcp/oauth/clients.ts`).
 */
import type { RequestHandler } from './$types';
import { registerClient } from '#lib/server/mcp/oauth/clients.ts';
import { oauthError, oauthJson } from '#lib/server/mcp/oauth/responses.ts';
import { createRateLimitResponse, oauthRateLimiter } from '#lib/server/middleware/rate-limit.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await oauthRateLimiter.consume(request))) {
		return createRateLimitResponse(oauthRateLimiter.retryAfterSeconds());
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return oauthError('invalid_client_metadata', 'The body must be JSON.');
	}

	const registered = registerClient(body);
	if (!registered.ok) return oauthError(registered.error, registered.message);

	const { client } = registered;
	return oauthJson(
		{
			client_id: client.id,
			client_id_issued_at: Math.floor(Date.now() / 1000),
			client_name: client.name,
			redirect_uris: client.redirectUris,
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none'
		},
		201
	);
};
