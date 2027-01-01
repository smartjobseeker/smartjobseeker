import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { fetchDeviceFrame, openPictures, TAKEN_BACK } from '#lib/server/device-screen.ts';

/**
 * GET /api/tunnel/screencast/:apiKeyId — one picture of the device's screen.
 *
 * For the browser view's refresh button. The view itself follows the screen
 * through `./stream`, which asks for these on the page's behalf.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const apiKeyId = parseIntParam(params.apiKeyId, 'apiKeyId');

	if (!(await hasDeviceAccess(apiKeyId, user.id))) {
		error(403, 'Not authorized for this device');
	}

	const done = openPictures.enter(user.id);
	if (!done) error(429, 'Still waiting for the last picture');

	try {
		const frame = await fetchDeviceFrame(apiKeyId, user.id);
		if (!frame || frame === TAKEN_BACK) return new Response(null, { status: 204 });
		return new Response(new Uint8Array(frame), {
			headers: {
				'Content-Type': 'image/jpeg',
				'Cache-Control': 'no-cache, no-store'
			}
		});
	} catch {
		return new Response(null, { status: 502 });
	} finally {
		done();
	}
};
