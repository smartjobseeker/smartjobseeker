import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { setTimeout as wait } from 'node:timers/promises';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';
import { tunnelControlFetchAs } from '#lib/server/tunnel-control.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { refusedToOpen } from '#lib/server/tunnel-refusal.ts';
import { requestRunStop, STOPPED_BY_DEVICE_OWNER } from '#lib/server/import-tasks/stop-run.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { api_keys } from '#lib/server/db/schema.ts';

/**
 * How long an import gets to stop. The worker looks for stops every five
 * seconds, and gives the scrape five more to end by itself.
 */
const STOP_WAIT_MS = 25_000;
const ASK_AGAIN_MS = 500;

/**
 * POST /api/tunnel/take-over/:apiKeyId — the device's owner ends somebody
 * else's turn on it, or anybody ends their own import. Answers once the browser is free, so the page can open it
 * for them the ordinary way, on their own profile.
 *
 * Body: { takeOver, runId }, what they agreed to end as it was offered to them:
 * a 'browser' opened by hand, or the 'import' `runId`, which is stopped the way
 * its own Stop button does it.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireAuth(locals);
	refuseDemoBrowserControl(user);
	const apiKeyId = parseIntParam(params.apiKeyId, 'apiKeyId');
	const body = (await request.json().catch(() => null)) as {
		takeOver?: unknown;
		runId?: unknown;
	} | null;
	const importToEnd = body?.takeOver === 'import' ? body.runId : null;
	if (importToEnd !== null && !Number.isSafeInteger(importToEnd)) {
		throw error(400, 'Which import to stop is missing');
	}

	// A share is enough to end their own import, and the tunnel server lets it end
	// nothing else. For the rest the device has to be theirs.
	const owned = await db.query.api_keys.findFirst({
		where: and(
			eq(api_keys.id, apiKeyId),
			eq(api_keys.user_id, user.id),
			eq(api_keys.revoked, false)
		),
		columns: { id: true }
	});
	if (!owned && (importToEnd === null || !(await hasDeviceAccess(apiKeyId, user.id)))) {
		throw error(403, 'Only the owner of this device can take the browser back');
	}

	const which = importToEnd === null ? '' : `?import=${importToEnd}`;
	let stopping = false;
	const giveUpAt = Date.now() + STOP_WAIT_MS;
	while (Date.now() < giveUpAt) {
		let res: Response;
		try {
			res = await tunnelControlFetchAs({ userId: user.id }, `/take-over/${apiKeyId}${which}`, {
				method: 'POST',
				signal: AbortSignal.timeout(5000)
			});
		} catch {
			throw error(502, 'Tunnel server unavailable');
		}
		if (!res.ok) {
			return await refusedToOpen(res, apiKeyId, {
				status: 502,
				message: 'The browser could not be taken back. Try again.'
			});
		}
		const { free, runId, own } = (await res.json()) as {
			free: boolean;
			runId: number | null;
			own?: boolean;
		};
		if (free) return json({ ok: true });
		if (runId !== null && !stopping) {
			stopping = true;
			// Their own is stopped like with its Stop button, which gives no reason.
			await requestRunStop(runId, own ? undefined : STOPPED_BY_DEVICE_OWNER);
		}
		await wait(ASK_AGAIN_MS);
	}
	throw error(409, 'The import is still stopping. Try again in a moment.');
};
