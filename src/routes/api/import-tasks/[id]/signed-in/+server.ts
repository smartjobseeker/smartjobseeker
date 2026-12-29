import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { search_tasks } from '#lib/server/db/schema.ts';
import { noteSignIn } from '#lib/server/import-tasks/site-sign-ins.ts';
import { resolveTunnelDevice } from '#lib/server/sjs-browser-status.ts';
import { doneWithBrowser } from '#lib/server/tunnel-control.ts';
import {
	parseIntParam,
	refuseDemoBrowserControl,
	requireAuth
} from '#lib/server/utils/api-helpers.ts';

/**
 * POST /api/import-tasks/[id]/signed-in
 *
 * The user says they signed in to the task's site, in the browser on a device.
 * Their word is taken: it only stops the task's page from asking, and the next
 * run writes down what it finds there. It also says they are done with that
 * browser, so imports that wait for it go on.
 *
 * Body: { apiKeyId: number }, the device the sign-in page was opened on.
 */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const user = requireAuth(locals);
	refuseDemoBrowserControl(user);
	const taskId = parseIntParam(params.id, 'import task');

	const task = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, taskId),
		columns: { profile_id: true, platform_id: true },
		with: { profile: { columns: { user_id: true } } }
	});
	if (!task) error(404, 'Import task not found');
	if (task.profile.user_id !== user.id) error(403, 'Not authorized for this task');
	if (!task.platform_id) error(400, 'Task has no platform');

	const body = (await request.json().catch(() => null)) as { apiKeyId?: unknown } | null;
	if (!Number.isInteger(body?.apiKeyId)) error(400, 'Which device is missing');
	const device = await resolveTunnelDevice(user.id, String(body!.apiKeyId));
	if (!device) error(404, 'That device is not connected');

	await noteSignIn(
		{ profileId: task.profile_id, platformId: task.platform_id, apiKeyId: device.apiKeyId },
		true
	);
	await doneWithBrowser(device.apiKeyId, user.id);
	return json({ ok: true });
};
