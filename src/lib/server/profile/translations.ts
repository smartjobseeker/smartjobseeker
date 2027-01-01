/**
 * Server-side translation resolver + tree applier for multi-language exports.
 *
 * `loadTranslator` bulk-loads a profile's overlays for one locale into a Map
 * (single query; the base language skips the DB entirely). `applyTranslations`
 * walks a loaded profile tree and overwrites the translatable fields in place —
 * so the Svelte render components need no changes: they just render whatever
 * string the field holds.
 *
 * See resume-translations.ts for the translatable-field vocabulary.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
	education,
	languages,
	profile_field_variants,
	profile_translations,
	references,
	side_project_achievements,
	side_projects,
	tech_skill_categories,
	work_experience_achievements,
	work_experience_projects,
	work_experiences
} from '#lib/server/db/schema.ts';
import {
	BASE_LOCALE,
	fieldsForEntity,
	isKnownLocale,
	isMultilineField,
	type TranslatableGroup,
	type TranslatableRow,
	translationKey
} from '#lib/resume-translations.ts';
import { localizeLanguageName } from '#lib/resume-template-labels.ts';
import { forEachTextField } from '#lib/profile-text-fields.ts';
import { variantFieldLabel, wordingName } from '#lib/field-variants.ts';

export interface Translator {
	locale: string;
	isBase: boolean;
	/** Overlay for (entity, id, field), or `base` when untranslated. */
	t: (entity: string, id: number | string, field: string, base: string | null) => string | null;
}

const IDENTITY: Translator = {
	locale: BASE_LOCALE,
	isBase: true,
	t: (_entity, _id, _field, base) => base
};

/**
 * The languages this profile has translated into, besides English. The resume
 * pages offer exactly these in their language picker, so they are every
 * language a version of this profile can be exported in.
 */
export async function translatedLocales(profileId: number): Promise<string[]> {
	const rows = await db
		.selectDistinct({ locale: profile_translations.locale })
		.from(profile_translations)
		.where(eq(profile_translations.profile_id, profileId));
	return rows
		.map((r) => r.locale)
		.filter((locale) => isKnownLocale(locale) && locale !== BASE_LOCALE)
		.sort();
}

/**
 * Load every translation for a profile in `locale` into an in-memory resolver.
 * One query; English/empty locale returns the identity resolver (no DB hit).
 */
export async function loadTranslator(
	profileId: number,
	locale: string | null | undefined
): Promise<Translator> {
	if (!locale || locale === BASE_LOCALE) return IDENTITY;

	const rows = await db
		.select({
			entity_type: profile_translations.entity_type,
			entity_id: profile_translations.entity_id,
			field: profile_translations.field,
			value: profile_translations.value
		})
		.from(profile_translations)
		.where(
			and(eq(profile_translations.profile_id, profileId), eq(profile_translations.locale, locale))
		);

	const map = new Map<string, string>();
	for (const r of rows) {
		map.set(translationKey(r.entity_type, r.entity_id, r.field), r.value);
	}

	return {
		locale,
		isBase: false,
		t: (entity, id, field, base) => map.get(translationKey(entity, id, field)) ?? base
	};
}

/**
 * A node of a loaded profile tree, addressed by field name.
 *
 * `unknown` values rather than `any`: this walks the tree against the registry
 * in resume-translations.ts and cannot know any node's shape, but every read
 * still has to say what it expects — which is what stops `row.id` being passed
 * to a Translator that wants a number.
 */
interface TreeNode {
	/**
	 * Declared, unlike the rest: every overlay is keyed on (entity, id, field),
	 * so an id that is not a number means the walk cannot address the row at all.
	 * The old `Record<string, any>` let `row.id` through as anything, and a
	 * missing id silently translated nothing.
	 */
	id?: number;
	[field: string]: unknown;
}

/**
 * The child rows at a tree key, or none.
 *
 * A TreeNode's values are `unknown`, so every `for (const x of node.children)`
 * needs to say it expects an array. That is the point: the old
 * `Record<string, any>` let a misspelled key iterate undefined and quietly
 * translate nothing.
 */
function childrenOf(node: TreeNode | null | undefined, key: string): TreeNode[] {
	const value = node?.[key];
	return Array.isArray(value) ? (value as TreeNode[]) : [];
}

/**
 * Apply the locale's overlays to a loaded profile tree, mutating it in place.
 * The fields are TRANSLATABLE_FIELDS in resume-translations.ts, found where
 * $lib/profile-text-fields.ts says each kind of row sits.
 */
export function applyTranslations(
	profile: TreeNode | null | undefined,
	tr: Translator
): typeof profile {
	if (tr.isBase || !profile) return profile;

	// Profile-level fields key on the profile id itself. Without one there is
	// nothing to look an overlay up by, so the tree goes back untranslated
	// rather than every field being keyed on `undefined`.
	//
	// A variant's wording is visited too, on its OWN key, not on the field it
	// can stand in for — the field's key holds the translation of the default.
	// See server/profile/field-variants.ts for why replacing one has to bring
	// its own language with it.
	if (profile.id === undefined) return profile;
	forEachTextField(profile, ({ entity, id, field, row }) => {
		// A language's name has its own rule, below.
		if (entity === 'language') return;
		const base = row[field];
		row[field] = tr.t(entity, id, field, base == null ? null : String(base));
	});

	// A language's name has a second source: ICU knows "English" in every
	// locale, so a row without an overlay is still localized — from its ISO
	// code, or failing that its English name. An overlay row wins.
	for (const lang of childrenOf(profile, 'languages')) {
		if (!lang || lang.id == null) continue;
		lang.name =
			tr.t('language', lang.id, 'name', null) ??
			localizeLanguageName(
				typeof lang.name === 'string' ? lang.name : null,
				typeof lang.language_code === 'string' ? lang.language_code : null,
				tr.locale
			);
	}

	return profile;
}

/**
 * Verify a (entity_type, entity_id) tuple belongs to `profileId`. Translation
 * writes are keyed by entity id supplied by the client, so every write MUST
 * confirm ownership first — otherwise one user could overwrite another's
 * translation (the overlay rows are read back per profile at render time).
 * Returns false for unknown entity types.
 */
export async function isEntityOwned(
	entity: string,
	id: number,
	profileId: number
): Promise<boolean> {
	switch (entity) {
		case 'profile':
			return id === profileId;
		case 'profile_field_variant':
			return (
				(
					await db
						.select({ id: profile_field_variants.id })
						.from(profile_field_variants)
						.where(
							and(
								eq(profile_field_variants.id, id),
								eq(profile_field_variants.profile_id, profileId)
							)
						)
				).length > 0
			);
		case 'work_experience':
			return (
				(
					await db
						.select({ id: work_experiences.id })
						.from(work_experiences)
						.where(and(eq(work_experiences.id, id), eq(work_experiences.profile_id, profileId)))
						.limit(1)
				).length > 0
			);
		case 'tech_skill_category':
			return (
				(
					await db
						.select({ id: tech_skill_categories.id })
						.from(tech_skill_categories)
						.where(
							and(eq(tech_skill_categories.id, id), eq(tech_skill_categories.profile_id, profileId))
						)
						.limit(1)
				).length > 0
			);
		case 'education':
			return (
				(
					await db
						.select({ id: education.id })
						.from(education)
						.where(and(eq(education.id, id), eq(education.profile_id, profileId)))
						.limit(1)
				).length > 0
			);
		case 'side_project':
			return (
				(
					await db
						.select({ id: side_projects.id })
						.from(side_projects)
						.where(and(eq(side_projects.id, id), eq(side_projects.profile_id, profileId)))
						.limit(1)
				).length > 0
			);
		case 'work_experience_achievement':
			return (
				(
					await db
						.select({ id: work_experience_achievements.id })
						.from(work_experience_achievements)
						.innerJoin(
							work_experiences,
							eq(work_experience_achievements.work_experience_id, work_experiences.id)
						)
						.where(
							and(
								eq(work_experience_achievements.id, id),
								eq(work_experiences.profile_id, profileId)
							)
						)
						.limit(1)
				).length > 0
			);
		case 'work_experience_project':
			return (
				(
					await db
						.select({ id: work_experience_projects.id })
						.from(work_experience_projects)
						.innerJoin(
							work_experiences,
							eq(work_experience_projects.work_experience_id, work_experiences.id)
						)
						.where(
							and(eq(work_experience_projects.id, id), eq(work_experiences.profile_id, profileId))
						)
						.limit(1)
				).length > 0
			);
		case 'side_project_achievement':
			return (
				(
					await db
						.select({ id: side_project_achievements.id })
						.from(side_project_achievements)
						.innerJoin(
							side_projects,
							eq(side_project_achievements.side_project_id, side_projects.id)
						)
						.where(
							and(eq(side_project_achievements.id, id), eq(side_projects.profile_id, profileId))
						)
						.limit(1)
				).length > 0
			);
		case 'language':
			return (
				(
					await db
						.select({ id: languages.id })
						.from(languages)
						.where(and(eq(languages.id, id), eq(languages.profile_id, profileId)))
						.limit(1)
				).length > 0
			);
		case 'reference':
			return (
				(
					await db
						.select({ id: references.id })
						.from(references)
						.where(and(eq(references.id, id), eq(references.profile_id, profileId)))
						.limit(1)
				).length > 0
			);
		default:
			return false;
	}
}

/**
 * Write one translation, or remove it when `value` is empty. Returns the text it
 * replaced, or null. The caller has asked `isEntityOwned`.
 */
export async function storeTranslation(
	profileId: number,
	at: { entity: string; id: number; field: string; locale: string },
	value: string
): Promise<string | null> {
	const text = value.trim();
	const own = and(
		eq(profile_translations.profile_id, profileId),
		eq(profile_translations.entity_type, at.entity),
		eq(profile_translations.entity_id, at.id),
		eq(profile_translations.field, at.field),
		eq(profile_translations.locale, at.locale)
	);
	const [before] = await db
		.select({ value: profile_translations.value })
		.from(profile_translations)
		.where(own);

	if (!text) {
		await db.delete(profile_translations).where(own);
		return before?.value ?? null;
	}
	const now = new Date();
	await db
		.insert(profile_translations)
		.values({
			profile_id: profileId,
			entity_type: at.entity,
			entity_id: at.id,
			field: at.field,
			locale: at.locale,
			value: text,
			date_created: now,
			date_updated: now
		})
		.onConflictDoUpdate({
			target: [
				profile_translations.profile_id,
				profile_translations.entity_type,
				profile_translations.entity_id,
				profile_translations.field,
				profile_translations.locale
			],
			set: { value: text, date_updated: now }
		});
	return before?.value ?? null;
}

/** One wording's text in another language. */
export interface WordingTranslation {
	locale: string;
	value: string;
}

/**
 * The translations of these wordings, by wording. For what copies or exports
 * the text written for one version: it can be written in any language.
 */
export async function translationsOfWordings(
	variantIds: number[]
): Promise<Map<number, WordingTranslation[]>> {
	const byId = new Map<number, WordingTranslation[]>();
	if (variantIds.length === 0) return byId;
	const rows = await db
		.select({
			id: profile_translations.entity_id,
			locale: profile_translations.locale,
			value: profile_translations.value
		})
		.from(profile_translations)
		.where(
			and(
				eq(profile_translations.entity_type, 'profile_field_variant'),
				inArray(profile_translations.entity_id, variantIds)
			)
		)
		.orderBy(asc(profile_translations.id));
	for (const { id, ...text } of rows) byId.set(id, [...(byId.get(id) ?? []), text]);
	return byId;
}

/** A wording's translations as rows, for the wording a copy or an import made of it. */
export function wordingTranslationRows(
	profileId: number,
	variantId: number,
	texts: WordingTranslation[]
): (typeof profile_translations.$inferInsert)[] {
	const now = new Date();
	return texts.map(({ locale, value }) => ({
		profile_id: profileId,
		entity_type: 'profile_field_variant',
		entity_id: variantId,
		field: 'value',
		locale,
		value,
		date_created: now,
		date_updated: now
	}));
}

/**
 * Batch variant of {@link isEntityOwned}: the set of owned entity ids per type
 * for a profile (one query per entity type, independent of how many rows are being saved).
 * Used by the overview page which writes many fields at once.
 */
export async function loadOwnedEntityIds(profileId: number): Promise<Record<string, Set<number>>> {
	const [we, wea, wep, cats, edu, sp, spa, langs, refs] = await Promise.all([
		db
			.select({ id: work_experiences.id })
			.from(work_experiences)
			.where(eq(work_experiences.profile_id, profileId)),
		db
			.select({ id: work_experience_achievements.id })
			.from(work_experience_achievements)
			.innerJoin(
				work_experiences,
				eq(work_experience_achievements.work_experience_id, work_experiences.id)
			)
			.where(eq(work_experiences.profile_id, profileId)),
		db
			.select({ id: work_experience_projects.id })
			.from(work_experience_projects)
			.innerJoin(
				work_experiences,
				eq(work_experience_projects.work_experience_id, work_experiences.id)
			)
			.where(eq(work_experiences.profile_id, profileId)),
		db
			.select({ id: tech_skill_categories.id })
			.from(tech_skill_categories)
			.where(eq(tech_skill_categories.profile_id, profileId)),
		db.select({ id: education.id }).from(education).where(eq(education.profile_id, profileId)),
		db
			.select({ id: side_projects.id })
			.from(side_projects)
			.where(eq(side_projects.profile_id, profileId)),
		db
			.select({ id: side_project_achievements.id })
			.from(side_project_achievements)
			.innerJoin(side_projects, eq(side_project_achievements.side_project_id, side_projects.id))
			.where(eq(side_projects.profile_id, profileId)),
		db.select({ id: languages.id }).from(languages).where(eq(languages.profile_id, profileId)),
		db.select({ id: references.id }).from(references).where(eq(references.profile_id, profileId))
	]);
	return {
		profile: new Set([profileId]),
		work_experience: new Set(we.map((r) => r.id)),
		work_experience_achievement: new Set(wea.map((r) => r.id)),
		work_experience_project: new Set(wep.map((r) => r.id)),
		tech_skill_category: new Set(cats.map((r) => r.id)),
		education: new Set(edu.map((r) => r.id)),
		side_project: new Set(sp.map((r) => r.id)),
		side_project_achievement: new Set(spa.map((r) => r.id)),
		language: new Set(langs.map((r) => r.id)),
		reference: new Set(refs.map((r) => r.id))
	};
}

/** Append a registered entity's non-empty fields as editor rows. */
function pushRows(
	rows: TranslatableRow[],
	entity: string,
	id: number | undefined,
	obj: TreeNode,
	labelPrefix = ''
): void {
	if (id === undefined) return;
	for (const f of fieldsForEntity(entity)) {
		const base = String(obj?.[f.field] ?? '');
		if (!base.trim()) continue;
		rows.push({
			entity,
			id,
			field: f.field,
			label: labelPrefix ? `${labelPrefix} — ${f.label}` : f.label,
			base,
			multiline: isMultilineField(f.field)
		});
	}
}

/**
 * Walk a loaded profile tree and collect every translatable field that has a
 * non-empty English base, grouped for the editor UI. Same tree shape as
 * applyTranslations; only fields with real content are surfaced.
 */
export function collectTranslatable(profile: TreeNode | null | undefined): TranslatableGroup[] {
	const groups: TranslatableGroup[] = [];
	if (!profile) return groups;

	const profileRows: TranslatableRow[] = [];
	pushRows(profileRows, 'profile', profile.id, profile);
	if (profileRows.length) {
		groups.push({ key: 'profile', title: 'Profile', rows: profileRows });
	}

	for (const we of childrenOf(profile, 'work_experiences')) {
		const rows: TranslatableRow[] = [];
		pushRows(rows, 'work_experience', we.id, we);
		childrenOf(we, 'work_experience_achievements').forEach((a, i) => {
			const base = String(a?.description ?? '');
			if (!base.trim() || a.id === undefined) return;
			rows.push({
				entity: 'work_experience_achievement',
				id: a.id,
				field: 'description',
				label: `Achievement ${i + 1}`,
				base,
				multiline: true
			});
		});
		const projects = childrenOf(we, 'work_experience_projects');
		projects.forEach((p, i) => {
			const name = typeof p.name === 'string' ? p.name.trim() : '';
			pushRows(rows, 'work_experience_project', Number(p.id), p, name || `Project ${i + 1}`);
		});
		if (rows.length) {
			groups.push({
				key: `we-${we.id}`,
				title: `Work experience — ${we.name || we.position || ''}`.trim(),
				rows
			});
		}
	}

	const skillRows: TranslatableRow[] = [];
	for (const cat of childrenOf(profile, 'tech_skill_categories')) {
		pushRows(
			skillRows,
			'tech_skill_category',
			cat.id,
			cat,
			typeof cat.name === 'string' ? cat.name : 'Category'
		);
	}
	if (skillRows.length) {
		groups.push({ key: 'skills', title: 'Skill categories', rows: skillRows });
	}

	for (const edu of childrenOf(profile, 'educations')) {
		const rows: TranslatableRow[] = [];
		pushRows(rows, 'education', edu.id, edu);
		if (rows.length) {
			groups.push({
				key: `edu-${edu.id}`,
				title: `Education — ${edu.institution || ''}`.trim(),
				rows
			});
		}
	}

	for (const sp of childrenOf(profile, 'side_projects')) {
		const rows: TranslatableRow[] = [];
		pushRows(rows, 'side_project', sp.id, sp);
		childrenOf(sp, 'side_project_achievements').forEach((a, i) => {
			const base = String(a?.description ?? '');
			if (!base.trim() || a.id === undefined) return;
			rows.push({
				entity: 'side_project_achievement',
				id: a.id,
				field: 'description',
				label: `Achievement ${i + 1}`,
				base,
				multiline: true
			});
		});
		if (rows.length) {
			groups.push({
				key: `sp-${sp.id}`,
				title: `Project — ${sp.name || ''}`.trim(),
				rows
			});
		}
	}

	// One group for every alternative wording, labelled by the field it varies
	// so the editor reads "Professional Summary — Backend-leaning" rather than
	// four rows called "Wording". A role's wording names the employer too —
	// "Position at Initech — Agency" — since several roles can each have one of
	// the same name.
	const variantRows: TranslatableRow[] = [];
	const contextOf = new Map<string, string[]>();
	forEachTextField(profile, ({ entity, id, field, context }) =>
		contextOf.set(translationKey(entity, id, field), context)
	);
	// Not the text written for one job: it is written in one language, and only
	// changed on that job's document.
	const allVariants = childrenOf(profile, 'field_variants').filter((v) => !v.version_id);
	const listed = allVariants
		.filter((v) => v.id !== undefined)
		.map((v) => ({
			id: Number(v.id),
			entity: String(v.entity_type ?? ''),
			entity_id: Number(v.entity_id),
			field: String(v.field ?? '')
		}));
	for (const v of allVariants) {
		const base = String(v?.value ?? '');
		if (!base.trim() || v.id === undefined) continue;
		const entity = String(v.entity_type ?? '');
		const field = String(v.field ?? '');
		const where = contextOf.get(translationKey(entity, Number(v.entity_id), field)) ?? [];
		const what = variantFieldLabel(entity, field);
		variantRows.push({
			entity: 'profile_field_variant',
			id: v.id,
			field: 'value',
			label: `${where.length ? `${what} · ${where.join(' · ')}` : what} — ${wordingName({ id: Number(v.id), label: String(v.label ?? ''), entity, entity_id: Number(v.entity_id), field }, listed)}`,
			base,
			multiline: isMultilineField(field)
		});
	}
	if (variantRows.length) {
		groups.push({ key: 'field-variants', title: 'Alternative wordings', rows: variantRows });
	}

	for (const ref of childrenOf(profile, 'references')) {
		const rows: TranslatableRow[] = [];
		pushRows(rows, 'reference', ref.id, ref);
		if (rows.length) {
			groups.push({
				key: `ref-${ref.id}`,
				title: `Reference — ${ref.author || ''}`.trim(),
				rows
			});
		}
	}

	const languageRows: TranslatableRow[] = [];
	for (const lang of childrenOf(profile, 'languages')) {
		pushRows(
			languageRows,
			'language',
			lang.id,
			lang,
			typeof lang.name === 'string' ? lang.name : 'Language'
		);
	}
	if (languageRows.length) {
		groups.push({ key: 'languages', title: 'Languages', rows: languageRows });
	}

	return groups;
}
