import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { search_tasks } from '#lib/server/db/schema.ts';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';
import { resolveTunnelDevice } from '#lib/server/sjs-browser-status.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import {
	OPEN_BROWSER_TIMEOUT_MS,
	tunnelControlFetchAs,
	tunnelRefusalStatus
} from '#lib/server/tunnel-control.ts';

/**
 * POST /api/import-tasks/[id]/open-browser
 *
 * Open a new tab in the user's NAS Chrome (via the running tunnel device)
 * and navigate it to the task's platform URL. Lets the user reach the
 * platform manually — e.g. to toggle a site's display language — without
 * queuing a scrape. The Chrome process is the same one the scraper uses,
 * so cookies / login state are shared and any change the user makes
 * persists into the next scrape.
 *
 * Body: { url?: string } — optional override; defaults to the platform's
 * search_page_url, then platform.url.
 */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const user = requireAuth(locals);
	refuseDemoBrowserControl(user);
	const taskId = parseIntParam(params.id, 'import task');

	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, taskId),
		with: {
			profile: { columns: { user_id: true } },
			job_platform: { columns: { url: true, search_page_url: true } }
		}
	});
	if (!task) throw error(404, 'Import task not found');
	if (task.profile.user_id !== user.id) {
		throw error(403, 'Not authorized for this task');
	}

	let url: string | undefined;
	try {
		const body = (await request.json().catch(() => ({}))) as {
			url?: unknown;
		};
		if (typeof body.url === 'string' && body.url.trim()) {
			url = body.url.trim();
		}
	} catch {
		// Empty body is fine — fall through to platform defaults.
	}
	if (url) {
		// The override is a navigation target for a real browser, so it gets
		// the same check every stored URL passed when it was saved. The
		// defaults below were validated on write; this one arrives raw.
		const verdict = checkPublicHttpUrl(url);
		if (!verdict.ok) {
			throw error(400, `That URL can't be opened: ${verdict.reason}`);
		}
	} else {
		url =
			task.job_platform?.search_page_url || task.job_platform?.url || task.search_url || undefined;
	}
	if (!url) {
		throw error(400, 'Task has no platform URL configured');
	}

	// Pin to the task's configured device first; only fall back to the
	// user's preferred device if the task is unpinned. The scrape itself
	// uses the pinned device, so a manual open should land on the same
	// Chrome instance — otherwise cookie state diverges.
	const apiKeyIdRaw = task.sjsbrowser_api_key != null ? String(task.sjsbrowser_api_key) : null;
	const device = await resolveTunnelDevice(user.id, apiKeyIdRaw);
	if (!device) {
		throw error(404, 'No connected tunnel device for this task');
	}

	try {
		const viewer = { userId: user.id, profileId: task.profile_id };
		const res = await tunnelControlFetchAs(viewer, `/open-page/${device.apiKeyId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ url }),
			signal: AbortSignal.timeout(OPEN_BROWSER_TIMEOUT_MS)
		});
		if (!res.ok) {
			const data = await res.json().catch(() => ({ error: 'Unknown error' }));
			throw error(tunnelRefusalStatus(res.status, 502), data.error || 'Failed to open page');
		}
		return json({ ok: true, url, apiKeyId: device.apiKeyId });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		throw error(502, 'Tunnel server unavailable');
	}
};
