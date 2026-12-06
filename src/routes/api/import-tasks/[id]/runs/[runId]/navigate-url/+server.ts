import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { search_task_runs, search_tasks } from '#lib/server/db/schema.ts';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { submitPendingAction } from '#lib/server/scraper/pending-action.ts';

/**
 * POST /api/import-tasks/[id]/runs/[runId]/navigate-url
 *
 * Navigate the live browser to a URL. Used for magic-link login: the user
 * receives a login link via email and pastes it here. Routed through the
 * scraper itself, which owns the browser connection, so it works the same for
 * the user's own Chrome over the tunnel as for the local dev Chrome.
 *
 * Body: { url: string }
 */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const user = requireAuth(locals);
	refuseDemoBrowserControl(user);
	const searchTaskId = parseIntParam(params.id, 'job search');
	const runId = parseIntParam(params.runId, 'run');

	let body: { url?: string };
	try {
		body = await request.json();
	} catch {
		throw error(400, 'Invalid JSON body');
	}

	const { url } = body;
	if (!url || typeof url !== 'string') {
		throw error(400, "Missing or invalid 'url' field");
	}

	// A navigation target for a real, signed-in browser: http(s) to a public
	// host only, the check "Open Browser" applies. Without it this took
	// `file:` paths, `chrome:` pages and addresses on the device's own network.
	const verdict = checkPublicHttpUrl(url);
	if (!verdict.ok) {
		throw error(400, `That URL can't be opened: ${verdict.reason}`);
	}

	const searchTask = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		columns: { profile_id: true },
		with: { profile: { columns: { user_id: true } } }
	});

	if (!searchTask) throw error(404, 'Job search not found');
	if (searchTask.profile.user_id !== user.id) {
		throw error(403, 'Not authorized');
	}

	const run = await db.query.search_task_runs.findFirst({
		where: and(eq(search_task_runs.id, runId), eq(search_task_runs.search_task_id, searchTaskId)),
		columns: { status: true }
	});

	if (!run) throw error(404, 'Run not found');
	if (!['running', 'blocked'].includes(run.status)) {
		throw error(400, `Run is not active (status: ${run.status})`);
	}

	// Navigation can take longer than a typical type-text — give it more headroom
	const result = await submitPendingAction(
		runId,
		{
			type: 'navigate_url',
			url
		},
		{ timeoutMs: 45_000 }
	);

	return json(result);
};
