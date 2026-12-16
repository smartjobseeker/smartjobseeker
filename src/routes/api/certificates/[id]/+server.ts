import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { patchOwnedRow, requireRowActor } from '#lib/server/profile/write-http.ts';

/** The certificate's own page saves through here; see /api/education/[id]. */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const id = parseIntParam(params.id, 'certificate');

	const actor = await requireRowActor('certificate', id, user.id);
	await patchOwnedRow('certificate', actor, id, await request.json());

	return json({ success: true });
};
