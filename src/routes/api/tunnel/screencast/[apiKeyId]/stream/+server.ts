import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { openScreens, SCREEN_EVERY_MS, screenStream } from '#lib/server/device-screen.ts';

/**
 * GET /api/tunnel/screencast/:apiKeyId/stream — the device's screen, as it
 * changes, for as long as the page keeps the stream open.
 *
 * Server-sent events, one JPEG in base64 per message (`device-screen.ts`).
 * `?pace=steer` asks four times as often, for a user steering the browser by
 * hand. Watching only, so a demo account may open it like the one-off
 * picture beside it.
 */
export const GET: RequestHandler = async ({ params, locals, url }) => {
	const user = requireAuth(locals);
	const apiKeyId = parseIntParam(params.apiKeyId, 'apiKeyId');

	if (!(await hasDeviceAccess(apiKeyId, user.id))) {
		error(403, 'Not authorized for this device');
	}

	const everyMs =
		url.searchParams.get('pace') === 'steer' ? SCREEN_EVERY_MS.steer : SCREEN_EVERY_MS.watch;

	const onEnd = openScreens.enter(user.id);
	if (!onEnd) error(429, 'This browser is open in too many places. Close one of them first.');

	return new Response(screenStream(apiKeyId, user.id, { everyMs, onEnd }), {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-store',
			'X-Accel-Buffering': 'no'
		}
	});
};
