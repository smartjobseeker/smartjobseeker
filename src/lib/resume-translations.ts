/**
 * Multi-language resume/CV export.
 *
 * English is the canonical/base language — it stays in the profile's existing
 * columns. Every other language is a sparse OVERLAY stored in the
 * `profile_translations` sidecar table (see schema.ts): one row per
 * (entity_type, entity_id, field, locale). A missing translation falls back to
 * the English base value, so partial translations never block an export.
 *
 * This registry is the single source of truth for WHICH fields are
 * translatable. It drives both the editor UI (which inputs get a language
 * switcher) and the export resolver (which fields to overlay). Same pattern as
 * resume-contact-fields.ts.
 *
 * Client-safe: pure data + helpers, no DB. The resolver lives server-side in
 * server/profile/translations.ts.
 */

/** Canonical language; never stored in profile_translations. */
export const BASE_LOCALE = 'en';

export interface LocaleDef {
	code: string;
	label: string; // English name
	nativeLabel: string; // endonym, shown in the switcher
}

/** Languages the UI offers. English is always the base and never stored. */
export const LOCALES: LocaleDef[] = [
	{ code: 'en', label: 'English', nativeLabel: 'English' },
	{ code: 'nl', label: 'Dutch', nativeLabel: 'Nederlands' },
	{ code: 'de', label: 'German', nativeLabel: 'Deutsch' },
	{ code: 'fr', label: 'French', nativeLabel: 'Français' },
	{ code: 'es', label: 'Spanish', nativeLabel: 'Español' }
];

export function isKnownLocale(code: string | null | undefined): code is string {
	return !!code && LOCALES.some((l) => l.code === code);
}

/** Every language a translation can be written in: all of the above but the base. */
export const TRANSLATION_LOCALES: string[] = LOCALES.filter((l) => l.code !== BASE_LOCALE).map(
	(l) => l.code
);

/**
 * The languages a profile edits in: the tabs every translatable field shows.
 *
 * A display choice and nothing more. A language left out keeps its
 * translations, and a resume set to that language still prints them; only the
 * tab goes. Most people write in one or two languages, and five tabs on every
 * field said the opposite.
 *
 * `chosen` is what the applicant picked (kept in `ui_preferences`), and wins
 * when it is a list. Until they pick, the answer is the base plus every
 * language the profile already holds a translation in, so nobody loses a tab
 * they were using and somebody who never translated sees none.
 *
 * Always starts with the base, then the rest in `LOCALES` order, whatever
 * order they came in: the tabs should not move about with the clicks that
 * made them.
 */
export function editingLocales(chosen: unknown, translated: Iterable<string>): string[] {
	const wanted = new Set<string>(
		Array.isArray(chosen) ? chosen.filter((c): c is string => typeof c === 'string') : translated
	);
	return LOCALES.filter((l) => l.code === BASE_LOCALE || wanted.has(l.code)).map((l) => l.code);
}

/** Key in `profiles.ui_preferences` holding the applicant's pick for `editingLocales`. */
export const EDITING_LOCALES_PREF = 'editing_locales';

/** A language's English name, for prose that has to say which one: "Dutch". */
export function localeLabel(code: string): string {
	return LOCALES.find((l) => l.code === code)?.label ?? code;
}

/** A translatable text field on some profile entity. */
export interface TranslatableField {
	/** Stable key persisted in profile_translations.entity_type. */
	entity: string;
	/** Column/field name persisted in profile_translations.field. */
	field: string;
	/** Human label for the editor UI switcher. */
	label: string;
}

/**
 * Every field that can be translated, grouped by entity. The `entity` and
 * `field` values are stable strings persisted in the DB — renaming one orphans
 * existing rows, so treat this as an append-only vocabulary.
 */
export const TRANSLATABLE_FIELDS: TranslatableField[] = [
	// In the order the profile page and a document show them.
	{ entity: 'profile', field: 'title', label: 'Title' },
	{ entity: 'profile', field: 'subtitle', label: 'Subtitle' },
	{ entity: 'profile', field: 'headline', label: 'Headline' },
	{ entity: 'profile', field: 'summary', label: 'Summary' },
	{ entity: 'profile', field: 'about_me_text', label: 'About me' },
	{ entity: 'profile', field: 'looking_for_text', label: 'Looking for' },
	{ entity: 'profile', field: 'location', label: 'Location' },
	// What the applicant's business does. No document prints it, but its homes
	// are in more than one language: a Dutch KvK register, an English contract
	// or side-work notice.
	{ entity: 'profile', field: 'business_activities', label: 'Business activities' },

	// An alternative wording is prose the applicant wrote, exactly like the
	// column it stands in for, so it needs the same treatment in a non-English
	// document. Keyed on the variant's own id rather than on the field it
	// belongs to: the field's translation is the translation of the DEFAULT
	// value, and a variant replacing it would otherwise be silently reverted to
	// English on every translated document. See server/profile/field-variants.ts
	// for why the overlay order makes that the only workable key.
	{ entity: 'profile_field_variant', field: 'value', label: 'Wording' },

	{ entity: 'work_experience', field: 'position', label: 'Position' },
	// A place is not always spelled the same in every language: The Hague is Den
	// Haag on a Dutch CV. Most places need no row at all, since a missing
	// translation falls back to the English.
	{ entity: 'work_experience', field: 'location', label: 'Location' },
	{ entity: 'work_experience', field: 'headline', label: 'Headline' },
	{ entity: 'work_experience', field: 'summary', label: 'Summary' },
	{ entity: 'work_experience', field: 'description', label: 'Description' },
	// The two lines of its card when it is featured on the site.
	{ entity: 'work_experience', field: 'featured_summary', label: 'Card summary' },
	{ entity: 'work_experience', field: 'featured_result', label: 'Card result' },

	{
		entity: 'work_experience_achievement',
		field: 'description',
		label: 'Achievement'
	},

	{ entity: 'work_experience_project', field: 'name', label: 'Project name' },
	{ entity: 'work_experience_project', field: 'project_role', label: 'Your role' },
	{ entity: 'work_experience_project', field: 'summary', label: 'Summary' },
	{ entity: 'work_experience_project', field: 'description', label: 'Description' },
	{ entity: 'work_experience_project', field: 'outcome', label: 'Outcome' },
	{ entity: 'work_experience_project', field: 'featured_summary', label: 'Card summary' },
	{ entity: 'work_experience_project', field: 'featured_result', label: 'Card result' },

	{ entity: 'tech_skill_category', field: 'name', label: 'Category name' },

	{ entity: 'education', field: 'area', label: 'Field of study' },
	{ entity: 'education', field: 'study_type', label: 'Degree' },
	{ entity: 'education', field: 'summary', label: 'Summary' },

	{ entity: 'side_project', field: 'name', label: 'Name' },
	{ entity: 'side_project', field: 'project_role', label: 'Your role' },
	{ entity: 'side_project', field: 'summary', label: 'Summary' },
	{ entity: 'side_project', field: 'description', label: 'Description' },
	{ entity: 'side_project', field: 'outcome', label: 'Outcome' },
	{ entity: 'side_project', field: 'featured_summary', label: 'Card summary' },
	{ entity: 'side_project', field: 'featured_result', label: 'Card result' },

	{
		entity: 'side_project_achievement',
		field: 'description',
		label: 'Achievement'
	},

	// A language's name is also localized on its own, from the row's ISO code
	// (localizeLanguageName in resume-template-labels.ts). An overlay row, when
	// one exists, wins — so "Chinese" can still be overridden with "Mandarijn".
	{ entity: 'language', field: 'name', label: 'Language' },

	// A referee's own words, and the job title they held when they wrote them.
	// The referee's NAME is not here on purpose: a person is called what they
	// are called in every language, and an overlay on it would be a second place
	// for a name to drift out of sync with the one in the quote.
	{ entity: 'reference', field: 'author_position', label: 'Position' },
	{ entity: 'reference', field: 'text', label: 'Reference' }
];

const FIELD_SET = new Set(TRANSLATABLE_FIELDS.map((f) => `${f.entity}:${f.field}`));

export function isTranslatable(entity: string, field: string): boolean {
	return FIELD_SET.has(`${entity}:${field}`);
}

export function fieldsForEntity(entity: string): TranslatableField[] {
	return TRANSLATABLE_FIELDS.filter((f) => f.entity === entity);
}

/** Longer fields get a textarea in the editor; the rest a single-line input. */
const MULTILINE_FIELDS = new Set([
	'summary',
	'description',
	'outcome',
	'note',
	'about_me_text',
	'looking_for_text',
	'business_activities',
	// A reference is a paragraph someone else wrote; `text` is translatable on
	// no other entity, so this does not widen anything else.
	'text'
]);

export function isMultilineField(field: string): boolean {
	return MULTILINE_FIELDS.has(field);
}

/** One editable field row in the translations editor (base + metadata). */
export interface TranslatableRow {
	entity: string;
	id: number;
	field: string;
	label: string;
	base: string;
	multiline: boolean;
}

/** A titled group of rows (a work experience, the profile, skills, …). */
export interface TranslatableGroup {
	key: string;
	title: string;
	rows: TranslatableRow[];
}

/** Map key shared by the resolver and the translations lookup. */
export function translationKey(entity: string, entityId: number | string, field: string): string {
	return `${entity}:${entityId}:${field}`;
}
