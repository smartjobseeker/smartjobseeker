/**
 * Which document templates one wording is the default in.
 *
 * A default is used by a document in that template for a field its version
 * leaves alone; see `withTemplateDefaults` in $lib/field-variants.ts. The
 * write is `setWordingTemplates`, which checks the wording and the templates
 * belong to this profile and keeps one default per field per template.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { setWordingTemplates } from '#lib/server/profile/field-variants.ts';

export const PUT: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	const body = await request.json().catch(() => null);
	const id = Number(body?.id);
	if (!Number.isInteger(id)) error(400, 'Invalid id');
	if (!Array.isArray(body?.templateIds)) error(400, 'templateIds must be a list');
	const templateIds = (body.templateIds as unknown[]).map(Number).filter(Number.isInteger);

	if (!(await setWordingTemplates({ profileId, variantId: id, templateIds }))) {
		error(403, 'Access denied');
	}

	await touchProfile(profileId);
	return json({ success: true });
};
