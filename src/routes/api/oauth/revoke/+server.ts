/**
 * POST /api/oauth/revoke: an app signs itself out (RFC 7009).
 *
 * Holding the token is the permission to end it. An unknown one gets the same
 * empty 200, as the standard asks: it does not work, which is what was wanted.
 */
import type { RequestHandler } from './$types';
import { revokeByToken } from '#lib/server/mcp/oauth/grants.ts';
import { oauthError } from '#lib/server/mcp/oauth/responses.ts';
import { createRateLimitResponse, oauthRateLimiter } from '#lib/server/middleware/rate-limit.ts';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await oauthRateLimiter.consume(request))) {
		return createRateLimitResponse(oauthRateLimiter.retryAfterSeconds());
	}
	const token = new URLSearchParams(await request.text()).get('token');
	if (!token) return oauthError('invalid_request', 'token is required.');
	await revokeByToken(token);
	return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
};
