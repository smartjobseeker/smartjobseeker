import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { OPEN_BROWSER_TIMEOUT_MS, tunnelControlFetchAs } from '#lib/server/tunnel-control.ts';
import { refusedToOpen } from '#lib/server/tunnel-refusal.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_tasks } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';

/**
 * POST /api/tunnel/vnc/:apiKeyId — Generate a short-lived VNC access token
 * for the specified device.
 *
 * Returns a WebSocket URL that noVNC can connect to for interactive browser
 * control. Body: { taskId }, the import task it is opened from. The device
 * first puts Chrome on the profile of that task, so the person sees their own
 * accounts and nobody else's.
 *
 * With `watch: true` nothing is opened: it is refused (409) unless they have
 * the browser already, by hand or through an import of theirs. The page asks
 * that by itself, and opening a browser keeps imports waiting.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireAuth(locals);
	const apiKeyId = parseIntParam(params.apiKeyId, 'apiKeyId');

	// Demo users get a read-only browser view — never interactive control of the
	// (shared, logged-in) browser. Defense in depth behind the hidden UI control.
	refuseDemoBrowserControl(user);

	const body = (await request.json().catch(() => null)) as {
		taskId?: unknown;
		watch?: unknown;
	} | null;
	if (!Number.isSafeInteger(body?.taskId)) throw error(400, 'taskId is required');
	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, body!.taskId as number),
		columns: { profile_id: true },
		with: { profile: { columns: { user_id: true } } }
	});
	if (!task || task.profile.user_id !== user.id) throw error(404, 'Import task not found');

	// Last, once the whole request is in: someone could start it, wait for the
	// share to end, and then send the rest.
	if (!(await hasDeviceAccess(apiKeyId, user.id))) {
		throw error(403, 'Not authorized for this device');
	}

	try {
		const viewer = { userId: user.id, profileId: task.profile_id };
		const path = `/vnc-token/${apiKeyId}${body!.watch === true ? '?watch=1' : ''}`;
		const res = await tunnelControlFetchAs(viewer, path, {
			method: 'POST',
			signal: AbortSignal.timeout(OPEN_BROWSER_TIMEOUT_MS)
		});

		if (!res.ok) {
			return await refusedToOpen(res, apiKeyId, {
				status: 500,
				message: 'Failed to create VNC token'
			});
		}

		const { token } = await res.json();
		return json({ token, apiKeyId });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		throw error(502, 'Tunnel server unavailable');
	}
};
