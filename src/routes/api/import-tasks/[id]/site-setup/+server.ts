import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { lastSiteSetup, startSiteSetup } from '#lib/server/import-tasks/site-setup.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';

/** POST /api/import-tasks/[id]/site-setup: look at the site this user added, in their browser. */
export const POST: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const outcome = await startSiteSetup(parseIntParam(params.id, 'import task'), user);
	if (!outcome.ok) error(outcome.status, outcome.error);
	return json({ ok: true });
};

/** GET /api/import-tasks/[id]/site-setup: how the last one stands. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const taskId = parseIntParam(params.id, 'import task');
	const [task] = await db
		.select({ platformId: search_tasks.platform_id })
		.from(search_tasks)
		.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
		.where(and(eq(search_tasks.id, taskId), eq(profiles.user_id, user.id)));
	if (!task) error(404, 'Import task not found');
	return json({ setup: task.platformId ? await lastSiteSetup(taskId, task.platformId) : null });
};
