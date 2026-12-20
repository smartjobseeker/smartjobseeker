/**
 * Where a new device trades the enrolment token an agent gave it for its own
 * device key (`mcp/device-enrolment.ts` says why there is a token at all).
 *
 * Under `/api/mcp` so the session gate lets it through
 * (`auth/public-api-routes.ts`): the token is the credential, as an upload
 * link is, and `redeemEnrolToken` refuses anything else.
 *
 * POST, JSON `{ "token": "…" }`. The answer is `{ device_key, api_key_id, name }`,
 * once; a second trade of the same token is a 409.
 */

import type { RequestHandler } from './$types';
import { redeemEnrolToken, verifyEnrolGrant } from '#lib/server/mcp/device-enrolment.ts';
import { createRateLimitResponse, mcpRateLimiter } from '#lib/server/middleware/rate-limit.ts';

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}

export const POST: RequestHandler = async ({ request }) => {
	let token: unknown;
	try {
		token = ((await request.json()) as { token?: unknown })?.token;
	} catch {
		return json({ error: 'Send JSON: { "token": "<enrolment token>" }.' }, 400);
	}
	if (typeof token !== 'string' || !token) {
		return json({ error: 'token is required.' }, 400);
	}

	// Counted against the issuing key, as an upload is, before any lookup; a
	// forged token has no key to count against and fails the signature first.
	const grant = verifyEnrolGrant(token);
	if (grant && !(await mcpRateLimiter.consumeKey(`mcp:${grant.keyId}`))) {
		return createRateLimitResponse(mcpRateLimiter.retryAfterSeconds());
	}

	const result = await redeemEnrolToken(token);
	if (!result.ok) return json({ error: result.error }, result.status);

	return json({ device_key: result.key, api_key_id: result.apiKeyId, name: result.name });
};
