/**
 * POST /api/oauth/token: an app trades a code, or a refresh token, for tokens.
 *
 * Called by the app and never by a browser with a session, so it takes a form
 * from anywhere (`net/cross-site-form.ts`) and goes by the body alone.
 */
import type { RequestHandler } from './$types';
import { redeemCode, refreshTokens, type GrantResult } from '#lib/server/mcp/oauth/grants.ts';
import { namesThisServer } from '#lib/server/mcp/oauth/metadata.ts';
import { oauthError, oauthJson } from '#lib/server/mcp/oauth/responses.ts';
import { createRateLimitResponse, oauthRateLimiter } from '#lib/server/middleware/rate-limit.ts';

export const POST: RequestHandler = async ({ request, url }) => {
	if (!(await oauthRateLimiter.consume(request))) {
		return createRateLimitResponse(oauthRateLimiter.retryAfterSeconds());
	}

	const form = new URLSearchParams(await request.text());
	const clientId = form.get('client_id');
	if (!clientId) return oauthError('invalid_request', 'client_id is required.');
	if (form.getAll('resource').some((resource) => !namesThisServer(resource, url))) {
		return oauthError('invalid_target', 'These tokens only work on this server.');
	}

	let tokens: GrantResult;
	try {
		switch (form.get('grant_type')) {
			case 'authorization_code': {
				const code = form.get('code');
				const redirectUri = form.get('redirect_uri');
				const verifier = form.get('code_verifier');
				if (!code || !redirectUri || !verifier) {
					return oauthError(
						'invalid_request',
						'code, redirect_uri and code_verifier are required.'
					);
				}
				tokens = await redeemCode({ code, clientId, redirectUri, verifier });
				break;
			}
			case 'refresh_token': {
				const refreshToken = form.get('refresh_token');
				if (!refreshToken) return oauthError('invalid_request', 'refresh_token is required.');
				tokens = await refreshTokens({ refreshToken, clientId });
				break;
			}
			default:
				return oauthError(
					'unsupported_grant_type',
					'Use authorization_code or refresh_token as the grant_type.'
				);
		}
	} catch (e) {
		// Not `invalid_grant`: an app throws its sign-in away on that, and this
		// is our trouble and probably over in a minute.
		console.error('[mcp-oauth] token request failed', e);
		return oauthError('server_error', 'Something went wrong here. Try again.', 500);
	}

	if (!tokens) return oauthError('invalid_grant', 'That is no longer valid. Sign in again.');
	return oauthJson({
		access_token: tokens.accessToken,
		token_type: 'Bearer',
		expires_in: tokens.expiresInSeconds,
		refresh_token: tokens.refreshToken,
		// What the person chose, which may not be what the app asked for.
		scope: `${tokens.scope} ${tokens.readScope}`
	});
};
