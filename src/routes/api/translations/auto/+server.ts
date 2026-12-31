import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { profile_translations } from '#lib/server/db/schema.ts';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { collectTranslatable, storeTranslation } from '#lib/server/profile/translations.ts';
import {
	historyEntityOf,
	inLanguage,
	recordOverlayEdits,
	type OverlayChange
} from '#lib/server/profile/overlay-history.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import {
	translateFields,
	translationChunks,
	type FieldToTranslate
} from '#lib/server/profile/auto-translate.ts';
import { CreditHoldError } from '#lib/server/llm/credit-hold.ts';
import { withoutQuotedAnswer } from '#lib/server/monitoring/quoted-answers.ts';
import { requireCredits } from '#lib/server/billing/require-credits.ts';
import { BASE_LOCALE, isKnownLocale, translationKey } from '#lib/resume-translations.ts';

/**
 * Auto-translate profile fields into a target language via the configured LLM
 * and store the results. Two modes:
 *   - single field: body has `entity`, `id`, `field` → translate just that one.
 *   - whole profile: omit those → translate every translatable field, skipping
 *     ones already translated unless `overwrite` is true.
 */
export const POST: RequestHandler = async ({ locals, cookies, request }) => {
	const user = requireAuth(locals);
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!profileId) error(400, 'No profile selected');

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') error(400, 'Invalid body');

	const locale = String(body.locale ?? '');
	if (!isKnownLocale(locale) || locale === BASE_LOCALE) {
		error(400, 'Invalid language');
	}
	const overwrite = body.overwrite === true;
	const single = body.entity != null && body.id != null && body.field != null;

	// Every translatable field with English content (also proves ownership: the
	// rows come from the caller's own profile tree).
	const profile = await getProfileByIdentifier(profileId);
	const allRows: FieldToTranslate[] = collectTranslatable(profile)
		.flatMap((g) => g.rows)
		.map((r) => ({ entity: r.entity, id: r.id, field: r.field, base: r.base }));

	let targets: FieldToTranslate[];
	if (single) {
		const entity = String(body.entity);
		const field = String(body.field);
		const id = Number(body.id);
		const match = allRows.find((r) => r.entity === entity && r.id === id && r.field === field);
		if (!match) error(404, 'Field not found');
		targets = [match];
	} else {
		targets = allRows;
		if (!overwrite) {
			const existing = await db
				.select({
					entity_type: profile_translations.entity_type,
					entity_id: profile_translations.entity_id,
					field: profile_translations.field
				})
				.from(profile_translations)
				.where(
					and(
						eq(profile_translations.profile_id, profileId),
						eq(profile_translations.locale, locale)
					)
				);
			const done = new Set(
				existing.map((e) => translationKey(e.entity_type, e.entity_id, e.field))
			);
			targets = targets.filter((r) => !done.has(translationKey(r.entity, r.id, r.field)));
		}
	}

	if (targets.length === 0) {
		return json({ translations: [], count: 0 });
	}

	// A credit a call at least.
	await requireCredits(user.id, translationChunks(targets).length);

	let translated: Map<number, string>;
	try {
		translated = await translateFields(targets, locale, user.id);
	} catch (e) {
		if (e instanceof CreditHoldError) error(429, e.message);
		// The message alone, without the answer it can quote: that is CV text.
		const message = withoutQuotedAnswer(e instanceof Error ? e.message : String(e));
		console.error(`[auto-translate] LLM error: ${message}`);
		error(502, 'Translation service failed');
	}

	const written: Array<{
		entity: string;
		id: number;
		field: string;
		locale: string;
		value: string;
	}> = [];

	/** What to log, one change per item. */
	const replaced = new Map<string, { entity: string; id: number; changes: OverlayChange[] }>();

	for (let i = 0; i < targets.length; i++) {
		const value = translated.get(i);
		if (!value) continue;
		const t = targets[i];
		const at = { entity: t.entity, id: t.id, field: t.field, locale };
		const before = await storeTranslation(profileId, at, value);
		// A first translation replaces nothing. One for every field of a profile
		// would push everything else off Recent Changes.
		if (single || before !== null) {
			const key = `${t.entity}:${t.id}`;
			const item = replaced.get(key) ?? { entity: t.entity, id: t.id, changes: [] };
			item.changes.push({ field: inLanguage(t.field, locale), before, after: value.trim() });
			replaced.set(key, item);
		}
		written.push({
			entity: t.entity,
			id: t.id,
			field: t.field,
			locale,
			value
		});
	}

	for (const { entity, id, changes } of replaced.values()) {
		const owner = historyEntityOf(entity);
		if (owner) await recordOverlayEdits({ entity: owner, id, profileId }, changes);
	}

	if (written.length > 0) await touchProfile(profileId);

	return json({ translations: written, count: written.length });
};
