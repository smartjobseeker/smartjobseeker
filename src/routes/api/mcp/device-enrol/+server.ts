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

import { isHttpError } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clientAddress } from '#lib/server/net/forwarded-address.ts';
import { redeemEnrolToken, verifyEnrolGrant } from '#lib/server/mcp/device-enrolment.ts';
import {
	createRateLimitResponse,
	deviceEnrolRateLimiter,
	mcpRateLimiter
} from '#lib/server/middleware/rate-limit.ts';
import { readJson } from '#lib/server/utils/api-helpers.ts';

/** A token is a few hundred characters: the longest is a 255-character name and a signature. */
const MAX_BODY_BYTES = 4 * 1024;

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}

export const POST: RequestHandler = async (event) => {
	// Before the body is read: anyone can send one (SEC-047).
	if (!(await deviceEnrolRateLimiter.consumeKey(clientAddress(event) ?? 'unknown'))) {
		return createRateLimitResponse(deviceEnrolRateLimiter.retryAfterSeconds());
	}

	let token: unknown;
	try {
		token = ((await readJson(event.request, MAX_BODY_BYTES)) as { token?: unknown })?.token;
	} catch (e) {
		if (isHttpError(e) && e.status === 413) return json({ error: 'That is too large.' }, 413);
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
