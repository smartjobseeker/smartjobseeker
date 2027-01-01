/**
 * The profile row's own edits, in the change log.
 *
 * The profile is not a section (see `PROFILE_FIELDS` in `api/profile/[id]`), so
 * `write.ts` never records it. Its columns land under two actions:
 *
 *  - the texts under `edit_profile`, spelled as the assistant spells them
 *    (`profile.summary`), so a person's edit and an agent's are one history with
 *    one undo;
 *  - everything else under `edit_basic_info`, which is a person's alone. It is
 *    not a capability on purpose: no agent may write a name or an address (see
 *    `basic-info.ts`), and none may read an old one either, so `list_changes`
 *    leaves these out.
 */
import { and, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles } from '#lib/server/db/schema.ts';
import { changeIsLive } from '#lib/server/legal/notices.ts';
import { TRANSLATION_LOCALES } from '#lib/resume-translations.ts';
import { isBasicInfoColumn, PROFILE_ROW } from './basic-info';
import { recordChangeQuietly, type RecordedChange } from './change-log';
import { storeTranslation } from './translations';

export const EDIT_BASIC_INFO = 'edit_basic_info';

export const BASIC_INFO_PAGE = { name: 'Basic Info', path: '/profile/edit' };

/** The columns only a person edits. The browser's language and timezone are settings, not texts. */
export const PROFILE_DETAIL_COLUMNS = [
	'name',
	'slug',
	'email_address',
	'phone_number',
	'personal_website',
	'location',
	'location_url',
	'location_timezone',
	'linkedin_profile',
	'github_profile',
	'country_code',
	'company_name',
	'street_address',
	'postal_code',
	'city',
	'vat_id',
	'kvk_number',
	'business_activities'
] as const;

type DetailColumn = (typeof PROFILE_DETAIL_COLUMNS)[number];

export function isDetailColumn(column: string): column is DetailColumn {
	return (PROFILE_DETAIL_COLUMNS as readonly string[]).includes(column);
}

/** A save of the profile row as the changes it is logged as: its texts, and its details. */
export function profileRowEdits(
	profileId: number,
	written: Record<string, unknown>,
	before: Record<string, unknown>
): RecordedChange[] {
	const edit = (action: string, label: string, columns: string[], prefix: string) => {
		const pick = (from: Record<string, unknown>) =>
			Object.fromEntries(columns.map((column) => [`${prefix}${column}`, from[column] ?? null]));
		return {
			profileId,
			source: 'ui' as const,
			action,
			target: { id: profileId, label },
			fields: pick(written),
			previous: pick(before)
		};
	};
	const columns = Object.keys(written);
	return [
		edit(
			'edit_profile',
			'your profile texts',
			columns.filter(isBasicInfoColumn),
			`${PROFILE_ROW}.`
		),
		edit(EDIT_BASIC_INFO, 'your details', columns.filter(isDetailColumn), '')
	].filter((change) => Object.keys(change.fields).length > 0);
}

/**
 * Record a save of the profile row. `before` is the row as it was. Not before
 * people were told that these texts are kept (`legal/notices.ts`).
 */
export async function recordProfileRowEdit(
	profileId: number,
	written: Record<string, unknown>,
	before: Record<string, unknown>
): Promise<void> {
	if (!(await changeIsLive('field-history'))) return;
	for (const change of profileRowEdits(profileId, written, before)) {
		await recordChangeQuietly(change);
	}
}

/** Put the details a change replaced back. Throws with a sentence for the applicant. */
export async function revertBasicInfo(
	profileId: number,
	previous: Record<string, unknown>
): Promise<void> {
	const patch = Object.fromEntries(
		Object.entries(previous).filter(([column]) => isDetailColumn(column))
	);
	// A location in Dutch is `location.nl`.
	const translated = Object.entries(previous).flatMap(([key, value]) => {
		const [field, locale] = key.split('.');
		return isDetailColumn(field) && TRANSLATION_LOCALES.includes(locale)
			? [{ field, locale, value: String(value ?? '') }]
			: [];
	});
	if (Object.keys(patch).length === 0 && translated.length === 0) {
		throw new Error('This change recorded nothing that can be put back.');
	}

	if (typeof patch.slug === 'string') {
		const taken = await db.query.profiles.findFirst({
			where: and(eq(profiles.slug, patch.slug), ne(profiles.id, profileId)),
			columns: { id: true }
		});
		if (taken) throw new Error('Another profile uses that URL slug now.');
	}

	await db
		.update(profiles)
		.set({ ...patch, date_updated: new Date(), printed_updated: new Date() })
		.where(eq(profiles.id, profileId));
	for (const { field, locale, value } of translated) {
		await storeTranslation(profileId, { entity: PROFILE_ROW, id: profileId, field, locale }, value);
	}
}
