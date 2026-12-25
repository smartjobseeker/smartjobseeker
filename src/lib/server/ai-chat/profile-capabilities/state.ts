/**
 * What a row holds now, as the model reads it, translations included.
 */
import type { ProfileResourceName, SectionRow } from '#lib/server/profile/resources.ts';
import { validatePatch } from '#lib/server/profile/write.ts';
import {
	languagesOf,
	LANGUAGES_KEY,
	parseTranslationField,
	readTranslations,
	translatableColumns,
	translatedLocales,
	translationField,
	translationRefusal,
	translationsIn
} from '#lib/server/profile/section-translations.ts';
import { localeLabel } from '#lib/resume-translations.ts';
import type { CapabilityActor, CapabilityTarget } from '../capabilities';
import { wireName } from './names';

/**
 * What the model sees of a row's current values.
 *
 * Long texts are shown as a length rather than in full, the same way the job
 * long-text capability does it and for the same reason: the texts themselves
 * already reach the model through the `profile` context source, which is built
 * from the profile and its work experiences. Printing them again here would
 * spend the budget twice to say the same thing, next to a profile blob that is
 * already the largest block in the prompt.
 */
export const INLINE_LIMIT = 160;

/**
 * `parents` rides along in `current` without being a field, so it is rendered
 * as what it is — the groups this row could be filed under — rather than as a
 * value someone could propose a new version of. The row's languages ride the
 * same way; see `LANGUAGES_KEY`.
 */
export const NOT_A_VALUE = new Set(['parents', LANGUAGES_KEY]);

/**
 * How much of a translation the model is shown before it is not shown at all.
 *
 * Far more than `INLINE_LIMIT`, because a long English value is in the profile
 * block above and a translation is nowhere else in the prompt. 800 covers the
 * longest measured on the profile this was built against, a 633-character Dutch
 * role summary. Past it the value is described rather than cut: a model shown
 * half a text and asked to edit it sends back half a text.
 */
const TRANSLATION_INLINE_LIMIT = 800;

export function renderState(current: Record<string, unknown>): string {
	const lines = Object.entries(current)
		.filter(([field]) => !NOT_A_VALUE.has(field))
		.map(([field, value]) => {
			if (value === null || value === undefined || value === '') return `  - ${field}: (not set)`;
			if (Array.isArray(value)) return `  - ${field}: ${value.join(', ')}`;

			const text = String(value);
			if (parseTranslationField(field)) {
				return text.length > TRANSLATION_INLINE_LIMIT
					? `  - ${field}: ${text.length} characters, too long to show here; translate the ` +
							`English afresh rather than editing it`
					: `  - ${field}: ${text}`;
			}
			return text.length > INLINE_LIMIT
				? `  - ${field}: ${text.length} characters, shown in full in their profile above`
				: `  - ${field}: ${text}`;
		});

	const groups = Array.isArray(current.parents) ? (current.parents as string[]) : null;

	return [
		`Current values:\n\n${lines.join('\n')}`,
		groups
			? `\n\nWhat it can be filed under, named exactly as written:\n\n${groups
					.map((group) => `  - ${group}`)
					.join('\n')}`
			: ''
	]
		.join('')
		.trimEnd();
}

/**
 * The languages this profile writes this section in, and one row's
 * translations in them.
 *
 * Nothing is read for a section with nothing translatable, and only the
 * language list for a profile that has never translated anything — which is
 * most of them, and which this keeps at one indexed query.
 */
export async function translationsOf(
	name: ProfileResourceName,
	id: number | null,
	actor: CapabilityActor
): Promise<{ languages: string[]; values: Record<string, string> }> {
	if (translatableColumns(name).length === 0) return { languages: [], values: {} };

	const languages = await translatedLocales(actor.profileId);
	if (languages.length === 0 || id === null) return { languages, values: {} };

	const values = (await readTranslations(actor.profileId, name, [id], languages)).get(id) ?? {};
	return { languages, values };
}

/**
 * A row's values as the model and the card read them: each column, followed by
 * its translation in every language the profile has started.
 *
 * Null where a translation has not been written, rather than absent. That is
 * what lets a model fill one — a field missing from `current` is refused by
 * `validate` as a language nobody started — and what makes filling it read as
 * additive to the tiering, which asks whether the value being replaced is blank.
 */
export function valuesWithTranslations(
	name: ProfileResourceName,
	columns: string[],
	row: SectionRow | null,
	translations: { languages: string[]; values: Record<string, string> }
): Record<string, unknown> {
	const translatable = translatableColumns(name);
	const values: Record<string, unknown> = {};

	for (const column of columns) {
		values[wireName(name, column)] = row?.[column] ?? null;
		if (!translatable.includes(column)) continue;
		for (const locale of translations.languages) {
			const field = translationField(name, column, locale);
			values[field] = translations.values[field] ?? null;
		}
	}

	if (translations.languages.length > 0) values[LANGUAGES_KEY] = translations.languages;
	return values;
}

/**
 * The translation half of a change, checked: the refusals `translationRefusal`
 * makes, then each new translation against the rule its English column is held
 * to. An achievement's 255 characters are a limit on the line, whatever
 * language it is written in.
 */
export function checkTranslations(
	name: ProfileResourceName,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const refusal = translationRefusal(name, proposed, current, languagesOf(current));
	if (refusal) return { ok: false, error: refusal };

	for (const [field, value] of Object.entries(translationsIn(name, proposed))) {
		if (value === null || value === undefined || value === '') continue;
		const column = parseTranslationField(field)?.column as string;
		const checked = validatePatch(name, { [column]: value });
		if (!checked.ok) return { ok: false, error: `${field}: ${checked.error}` };
	}

	return { ok: true };
}

/**
 * What one listed row already holds in other languages, as its list line says
 * it: "Dutch: text, author_position".
 *
 * Only a list needs this. A page about one row shows its translations among
 * its current values; a list shows labels, and without a note a model changing
 * a listed row's English has no way to know there is a Dutch version to keep in
 * step with it.
 */
function translationNote(name: ProfileResourceName, values: Record<string, string>): string {
	const byLanguage = new Map<string, string[]>();
	for (const field of Object.keys(values)) {
		const translation = parseTranslationField(field);
		if (!translation || translation.section !== name) continue;
		byLanguage.set(translation.locale, [
			...(byLanguage.get(translation.locale) ?? []),
			translation.column
		]);
	}

	return [...byLanguage]
		.map(([locale, columns]) => `${localeLabel(locale)}: ${columns.join(', ')}`)
		.join('; ');
}

/**
 * The generated sections' answer to `CapabilityDef.translations`: the
 * profile's languages, and for a list, what each row already has in them.
 */
export async function sectionTranslations(
	name: ProfileResourceName,
	targets: CapabilityTarget[],
	actor: CapabilityActor,
	withNotes: boolean
): Promise<{ languages: string[]; notes: Record<number, string> }> {
	const { languages } = await translationsOf(name, null, actor);
	if (languages.length === 0 || !withNotes || targets.length < 2) return { languages, notes: {} };

	const held = await readTranslations(
		actor.profileId,
		name,
		targets.map((t) => t.id),
		languages
	);
	const notes: Record<number, string> = {};
	for (const [id, values] of held) {
		const note = translationNote(name, values);
		if (note) notes[id] = note;
	}
	return { languages, notes };
}
