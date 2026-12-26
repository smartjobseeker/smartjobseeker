import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { tunnelControlFetchAs, tunnelRefusalStatus } from '#lib/server/tunnel-control.ts';

/**
 * POST /api/tunnel/input/:apiKeyId — Forward raw input events to the device.
 *
 * Accepts rawMouseEvent, rawScrollEvent, and rawKeyEvent payloads
 * and forwards them to the desktop app via the tunnel server. Keyed
 * directly on the api_key id (globally unique per device).
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireAuth(locals);
	const apiKeyId = parseIntParam(params.apiKeyId, 'apiKeyId');

	// Mouse and key events are the same control the live view gives.
	refuseDemoBrowserControl(user);

	const body = await request.json().catch(() => null);
	if (!body) throw error(400, 'Invalid JSON body');

	// Last, once the whole request is in: see the vnc route.
	if (!(await hasDeviceAccess(apiKeyId, user.id))) {
		throw error(403, 'Not authorized for this device');
	}

	try {
		const res = await tunnelControlFetchAs({ userId: user.id }, `/input/${apiKeyId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(5000)
		});

		if (!res.ok) {
			const data = await res.json().catch(() => ({ error: 'Unknown error' }));
			throw error(
				tunnelRefusalStatus(res.status, 500),
				data.error || 'Failed to forward input event'
			);
		}

		return json(await res.json());
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		throw error(502, 'Tunnel server unavailable');
	}
};
