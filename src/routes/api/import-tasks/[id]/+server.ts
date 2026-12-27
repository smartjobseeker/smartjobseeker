import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { search_tasks } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { parseBody, searchTaskUpdateSchema } from '#lib/server/validation/api-schemas.ts';
import { deleteImportTask } from '#lib/server/import-tasks/delete-task.ts';
import { updateImportTask } from '#lib/server/import-tasks/update-task.ts';

/**
 * PATCH /api/import-tasks/[id]
 *
 * Update job search settings (e.g. max_jobs). The rules are in
 * `import-tasks/update-task.ts`.
 */
export const PATCH: RequestHandler = async ({ params, locals, request }) => {
	const user = requireAuth(locals);
	const searchTaskId = parseIntParam(params.id, 'job search');
	const body = parseBody(searchTaskUpdateSchema, await request.json());

	// `locals.adminUser` is the impersonating admin, if any. Without it an admin
	// acting as a user cannot turn on `debug_screenshots` for the task they are
	// debugging, which is the case the toggle exists for.
	const isStaff =
		!!(user as { is_staff?: boolean }).is_staff ||
		!!(user as { is_admin?: boolean }).is_admin ||
		!!(locals.adminUser as { is_admin?: boolean } | null)?.is_admin;

	const outcome = await updateImportTask(searchTaskId, body, { user, isStaff });
	if (!outcome.ok) throw error(outcome.status, outcome.error);

	return json({ ok: true });
};

/**
 * DELETE /api/import-tasks/[id]
 *
 * Delete a job search task.
 */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const searchTaskId = parseIntParam(params.id, 'job search');

	const searchTask = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		with: { profile: { columns: { user_id: true } } }
	});

	if (!searchTask) {
		throw error(404, 'Job search not found');
	}

	if (searchTask.profile.user_id !== user.id) {
		throw error(403, 'Not authorized');
	}

	const refused = await deleteImportTask(searchTaskId);
	if (refused) throw error(409, refused);

	return json({ ok: true });
};
