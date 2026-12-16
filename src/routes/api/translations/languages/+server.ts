/**
 * PUT /api/translations/languages
 *
 * Which languages the selected profile's fields show a tab for. Body:
 * `{ languages: string[] }`; the base is implied and unknown codes are
 * dropped, so the answer is the list `editingLocales` makes of it.
 *
 * Kept in `ui_preferences` because it is a display choice: no translation is
 * written or removed here, and a resume in a hidden language prints the same
 * as before.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { BASE_LOCALE, EDITING_LOCALES_PREF, editingLocales } from '#lib/resume-translations.ts';

export const PUT: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	const body = await request.json().catch(() => null);
	if (!body || !Array.isArray(body.languages)) error(400, 'Expected { languages: string[] }');

	const languages = editingLocales(body.languages, []);

	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { ui_preferences: true }
	});
	if (!profile) error(404, 'Profile not found');

	const existing = (profile.ui_preferences ?? {}) as Record<string, unknown>;
	await db
		.update(profiles)
		.set({
			ui_preferences: {
				...existing,
				// Stored without the base: it is always on, and storing it would
				// make "only English" look like a list that forgot something.
				[EDITING_LOCALES_PREF]: languages.filter((l) => l !== BASE_LOCALE)
			}
		})
		.where(eq(profiles.id, profileId));

	return json({ languages });
};
