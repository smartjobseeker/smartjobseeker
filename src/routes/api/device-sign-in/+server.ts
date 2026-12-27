/**
 * Where the desktop app trades the code from `/connect-device` for its device
 * key (`device-sign-in/code.ts`).
 *
 * Called by the app without a session (`auth/public-api-routes.ts`): the code
 * and its verifier are the credential, and `redeemDeviceCode` refuses anything
 * else.
 *
 * GET says that this server has the sign-in. The app asks before it opens a
 * browser, because the server it points at can be older than the app, and
 * would show a page that does not exist.
 *
 * POST, JSON `{ "code": "…", "verifier": "…" }`. The answer is
 * `{ device_key, api_key_id, name }`, once.
 */

import type { RequestHandler } from './$types';
import { redeemDeviceCode } from '#lib/server/device-sign-in/code.ts';
import {
	createRateLimitResponse,
	deviceSignInRateLimiter
} from '#lib/server/middleware/rate-limit.ts';

function answer(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}

export const GET: RequestHandler = () => answer({ sign_in: true });

export const POST: RequestHandler = async ({ request }) => {
	if (!(await deviceSignInRateLimiter.consume(request))) {
		return createRateLimitResponse(deviceSignInRateLimiter.retryAfterSeconds());
	}

	let body: { code?: unknown; verifier?: unknown } | null;
	try {
		body = await request.json();
	} catch {
		body = null;
	}
	const { code, verifier } = body ?? {};
	if (typeof code !== 'string' || typeof verifier !== 'string') {
		return answer({ error: 'Send JSON: { "code": "…", "verifier": "…" }.' }, 400);
	}

	const result = await redeemDeviceCode({ code, verifier });
	if (!result.ok) return answer({ error: result.error }, result.status);
	return answer({ device_key: result.key, api_key_id: result.id, name: result.name });
};
