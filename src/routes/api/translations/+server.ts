import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profile_translations, profiles } from '#lib/server/db/schema.ts';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { isEntityOwned, storeTranslation } from '#lib/server/profile/translations.ts';
import {
	historyEntityOf,
	inLanguage,
	recordOverlayEdits
} from '#lib/server/profile/overlay-history.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import {
	BASE_LOCALE,
	EDITING_LOCALES_PREF,
	editingLocales,
	isKnownLocale,
	isTranslatable
} from '#lib/resume-translations.ts';

/**
 * All translation overlays for the caller's selected profile, and the
 * languages its fields show a tab for (see `editingLocales`).
 */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	const rows = await db
		.select({
			entity_type: profile_translations.entity_type,
			entity_id: profile_translations.entity_id,
			field: profile_translations.field,
			locale: profile_translations.locale,
			value: profile_translations.value
		})
		.from(profile_translations)
		.where(eq(profile_translations.profile_id, profileId));

	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { ui_preferences: true }
	});
	const prefs = (profile?.ui_preferences ?? {}) as Record<string, unknown>;
	const languages = editingLocales(
		prefs[EDITING_LOCALES_PREF],
		rows.map((r) => r.locale)
	);

	return json({ translations: rows, languages });
};

/** Upsert one field's translation, or delete it when the value is emptied. */
export const PUT: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') error(400, 'Invalid body');

	const entity = String(body.entity ?? '');
	const field = String(body.field ?? '');
	const locale = String(body.locale ?? '');
	const id = Number(body.id);
	const value = typeof body.value === 'string' ? body.value.trim() : '';

	if (!Number.isInteger(id)) error(400, 'Invalid id');
	if (!isTranslatable(entity, field)) error(400, 'Field is not translatable');
	if (!isKnownLocale(locale) || locale === BASE_LOCALE) {
		error(400, 'Invalid language');
	}

	// The entity id comes from the client — confirm it belongs to this profile
	// before writing, or a user could overwrite another profile's translation.
	if (!(await isEntityOwned(entity, id, profileId))) {
		error(403, 'Access denied');
	}

	const before = await storeTranslation(profileId, { entity, id, field, locale }, value);
	const owner = historyEntityOf(entity);
	if (owner) {
		await recordOverlayEdits({ entity: owner, id, profileId }, [
			{ field: inLanguage(field, locale), before, after: value || null }
		]);
	}

	await touchProfile(profileId);
	return json({ success: true, deleted: !value });
};
