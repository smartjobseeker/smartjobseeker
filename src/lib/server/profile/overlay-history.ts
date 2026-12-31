/**
 * Edits of the texts that lie over a field, in the change log: its translations
 * (`profile_translations`) and its alternative wordings (`profile_field_variants`).
 *
 * A translation is logged with the item it belongs to, spelled as the assistant
 * spells it (`work_experience.summary.nl`), so a person's edit and an agent's are
 * one history with one undo. Two are not the assistant's to write, and go under
 * the actions only a person has: the location and the business activities, with
 * the details they are part of.
 *
 * A wording is an item of its own, under `edit_profile_field_variant`, with its
 * text as `value` and its translations as `value.nl`.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_field_variants, profile_translations, profiles } from '#lib/server/db/schema.ts';
import {
	FIELD_VARIANT_ENTITY,
	FIELD_VARIANT_VALUE,
	variantFieldLabel
} from '#lib/field-variants.ts';
import { changeIsLive } from '#lib/server/legal/notices.ts';
import { fieldsForEntity, TRANSLATION_LOCALES } from '#lib/resume-translations.ts';
import { PROFILE_ROW, PROFILE_TEXTS_PAGE } from './basic-info';
import { recordChangeQuietly, type RecordedChange } from './change-log';
import { BASIC_INFO_PAGE, EDIT_BASIC_INFO, isDetailColumn } from './profile-row-history';
import { PROFILE_RESOURCES, type ProfileResourceName, type SectionRow } from './resources';
import { rowPagePath } from './row-page';
import { storeTranslation } from './translations';
import { readOwnedRow } from './write';

export const WORDING = FIELD_VARIANT_ENTITY;
export const EDIT_WORDING = `edit_${WORDING}`;

/** What a field belongs to: a row of a section, the profile itself, or a wording. */
export type HistoryEntity = ProfileResourceName | typeof PROFILE_ROW | typeof WORDING;

/** One item whose fields have a history, checked to be the user's own. */
export interface HistoryItem {
	entity: HistoryEntity;
	id: number;
	profileId: number;
}

/** What `profile_translations` calls this entity, where it translates anything. */
function translationEntityOf(entity: HistoryEntity): string | undefined {
	return entity === PROFILE_ROW || entity === WORDING
		? entity
		: PROFILE_RESOURCES[entity].translationEntity;
}

/** The entity whose history holds the edits of a translation. */
export function historyEntityOf(translationEntity: string): HistoryEntity | null {
	if (translationEntity === PROFILE_ROW || translationEntity === WORDING) return translationEntity;
	const section = Object.entries(PROFILE_RESOURCES).find(
		([, resource]) => resource.translationEntity === translationEntity
	);
	return section ? (section[0] as ProfileResourceName) : null;
}

/** A field in another language, as the history names it: `summary.nl`. */
export const inLanguage = (field: string, locale: string) => `${field}.${locale}`;

/** Every `field.locale` an entity can have. */
export function translatedFields(entity: HistoryEntity): string[] {
	const translated = translationEntityOf(entity);
	if (!translated) return [];
	return fieldsForEntity(translated).flatMap(({ field }) =>
		TRANSLATION_LOCALES.map((locale) => inLanguage(field, locale))
	);
}

/** An item's translations as they stand, by `field.locale`. */
export async function currentTranslations(item: HistoryItem): Promise<Record<string, string>> {
	const entity = translationEntityOf(item.entity);
	if (!entity) return {};
	const rows = await db
		.select({
			field: profile_translations.field,
			locale: profile_translations.locale,
			value: profile_translations.value
		})
		.from(profile_translations)
		.where(
			and(
				eq(profile_translations.profile_id, item.profileId),
				eq(profile_translations.entity_type, entity),
				eq(profile_translations.entity_id, item.id)
			)
		);
	return Object.fromEntries(rows.map((row) => [inLanguage(row.field, row.locale), row.value]));
}

/** The wording, when it is on one of this user's profiles. */
export async function ownedWording(id: number, userId: string): Promise<HistoryItem | null> {
	const [row] = await db
		.select({ profileId: profile_field_variants.profile_id })
		.from(profile_field_variants)
		.innerJoin(profiles, eq(profile_field_variants.profile_id, profiles.id))
		.where(and(eq(profile_field_variants.id, id), eq(profiles.user_id, userId)));
	return row ? { entity: WORDING, id, profileId: row.profileId } : null;
}

export async function currentWording(item: HistoryItem): Promise<Record<string, unknown>> {
	const [row] = await db
		.select({ value: profile_field_variants.value })
		.from(profile_field_variants)
		.where(
			and(
				eq(profile_field_variants.id, item.id),
				eq(profile_field_variants.profile_id, item.profileId)
			)
		);
	return row ?? {};
}

/** Where a wording is edited: the page of the field it is another text for. */
async function wordingPage(
	profileId: number,
	row: { entity_type: string; entity_id: number; field: string }
): Promise<string | undefined> {
	const entity = historyEntityOf(row.entity_type);
	if (entity === PROFILE_ROW) {
		return (isDetailColumn(row.field) ? BASIC_INFO_PAGE : PROFILE_TEXTS_PAGE).path;
	}
	if (entity === null || entity === WORDING) return undefined;
	return (
		(await rowPagePath(entity, { profileId }, row.entity_id)) ?? PROFILE_RESOURCES[entity].page.path
	);
}

/** What the log calls an item, or null when it is gone. */
async function targetOf(item: HistoryItem): Promise<RecordedChange['target'] | null> {
	const { entity, id, profileId } = item;
	if (entity === PROFILE_ROW) return { id, label: 'your profile texts' };
	if (entity === WORDING) {
		const row = await db.query.profile_field_variants.findFirst({
			where: and(
				eq(profile_field_variants.id, id),
				eq(profile_field_variants.profile_id, profileId)
			)
		});
		if (!row) return null;
		const field = variantFieldLabel(row.entity_type, row.field);
		return {
			id,
			label: row.label.trim() ? `${field}: ${row.label.trim()}` : field,
			path: await wordingPage(profileId, row)
		};
	}
	const row = await readOwnedRow(entity, { profileId }, id);
	return row && { id, label: PROFILE_RESOURCES[entity].rowLabel(row as SectionRow) };
}

export interface OverlayChange {
	/** `value` of a wording, or `field.locale`. */
	field: string;
	before: string | null;
	after: string | null;
}

/** Changes of one item's translations, or of a wording, as the log records them. */
export async function overlayEdits(
	item: HistoryItem,
	changes: OverlayChange[]
): Promise<RecordedChange[]> {
	const target = await targetOf(item);
	if (!target) return [];

	const { entity } = item;
	const isDetail = ({ field }: OverlayChange) =>
		entity === PROFILE_ROW && isDetailColumn(field.slice(0, field.lastIndexOf('.')));
	const edit = (
		action: string,
		prefix: string,
		of: OverlayChange[],
		label = target.label
	): RecordedChange => ({
		profileId: item.profileId,
		source: 'ui',
		action,
		target: { ...target, label },
		fields: Object.fromEntries(of.map((c) => [prefix + c.field, c.after])),
		previous: Object.fromEntries(of.map((c) => [prefix + c.field, c.before]))
	});

	return [
		edit(
			`edit_${entity}`,
			entity === WORDING ? '' : `${entity}.`,
			changes.filter((change) => !isDetail(change))
		),
		edit(EDIT_BASIC_INFO, '', changes.filter(isDetail), 'your details')
	].filter((change) => Object.keys(change.fields).length > 0);
}

/**
 * Record edits that were just saved. Never fails: the texts are stored by now.
 * Not before people were told that these are kept (`legal/notices.ts`).
 */
export async function recordOverlayEdits(
	item: HistoryItem,
	changes: OverlayChange[]
): Promise<void> {
	const changed = changes.filter((change) => change.before !== change.after);
	if (changed.length === 0 || !(await changeIsLive('field-history'))) return;
	try {
		for (const edit of await overlayEdits(item, changed)) await recordChangeQuietly(edit);
	} catch (e) {
		console.error('[change-log] could not record a change:', e);
	}
}

/** Put the texts of a wording that a change replaced back. */
export async function revertWording(
	profileId: number,
	id: number,
	previous: Record<string, unknown>
): Promise<void> {
	const owned = and(
		eq(profile_field_variants.id, id),
		eq(profile_field_variants.profile_id, profileId)
	);
	const [row] = await db
		.select({ id: profile_field_variants.id })
		.from(profile_field_variants)
		.where(owned);
	if (!row) throw new Error('This wording is no longer there.');

	const value = previous[FIELD_VARIANT_VALUE];
	if (typeof value === 'string' && value.trim()) {
		await db.update(profile_field_variants).set({ value, date_updated: new Date() }).where(owned);
	}
	for (const locale of TRANSLATION_LOCALES) {
		const key = inLanguage(FIELD_VARIANT_VALUE, locale);
		if (!(key in previous)) continue;
		await storeTranslation(
			profileId,
			{ entity: WORDING, id, field: FIELD_VARIANT_VALUE, locale },
			String(previous[key] ?? '')
		);
	}
}
