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
import { and, eq } from 'drizzle-orm';
import {
	education,
	languages,
	profile_field_variants,
	profile_translations,
	references,
	side_project_achievements,
	work_experience_project_achievements,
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
	type TranslatableGroup,
	type TranslatableRow,
	translationKey
} from '#lib/resume-translations.ts';
import { localizeLanguageName } from '#lib/resume-template-labels.ts';
import { variantFieldLabel } from '#lib/field-variants.ts';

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

/** Overwrite one field on a row when an overlay exists (no-op for the base). */
function overlay(
	tr: Translator,
	entity: string,
	row: TreeNode | null | undefined,
	field: string
): void {
	const id = row?.id;
	if (!row || (typeof id !== 'number' && typeof id !== 'string')) return;
	const base = row[field];
	row[field] = tr.t(entity, id, field, base == null ? null : String(base));
}

/**
 * Apply the locale's overlays to a loaded profile tree, mutating it in place.
 * The entity/field pairs mirror TRANSLATABLE_FIELDS in resume-translations.ts.
 */
export function applyTranslations(
	profile: TreeNode | null | undefined,
	tr: Translator
): typeof profile {
	if (tr.isBase || !profile) return profile;

	// Profile-level fields key on the profile id itself. Without one there is
	// nothing to look an overlay up by, so the tree goes back untranslated
	// rather than every field being keyed on `undefined`.
	const profileId = profile.id;
	if (profileId === undefined) return profile;
	for (const f of [
		'summary',
		'headline',
		'subtitle',
		'title',
		'about_me_text',
		'location',
		'business_activities'
	]) {
		const base = profile[f];
		profile[f] = tr.t('profile', profileId, f, base == null ? null : String(base));
	}

	for (const we of childrenOf(profile, 'work_experiences')) {
		for (const f of [
			'position',
			'location',
			'headline',
			'summary',
			'description',
			'featured_summary',
			'featured_result'
		]) {
			overlay(tr, 'work_experience', we, f);
		}
		for (const a of childrenOf(we, 'work_experience_achievements')) {
			overlay(tr, 'work_experience_achievement', a, 'description');
		}
		for (const p of childrenOf(we, 'work_experience_projects')) {
			for (const f of [
				'name',
				'project_role',
				'description',
				'featured_summary',
				'featured_result'
			]) {
				overlay(tr, 'work_experience_project', p, f);
			}
			for (const a of childrenOf(p, 'achievements')) {
				overlay(tr, 'work_experience_project_achievement', a, 'description');
			}
		}
	}

	for (const cat of childrenOf(profile, 'tech_skill_categories')) {
		overlay(tr, 'tech_skill_category', cat, 'name');
	}

	for (const edu of childrenOf(profile, 'educations')) {
		for (const f of ['area', 'study_type', 'summary']) {
			overlay(tr, 'education', edu, f);
		}
	}

	for (const sp of childrenOf(profile, 'side_projects')) {
		for (const f of ['name', 'project_role', 'summary', 'featured_summary', 'featured_result']) {
			overlay(tr, 'side_project', sp, f);
		}
		for (const a of childrenOf(sp, 'side_project_achievements')) {
			overlay(tr, 'side_project_achievement', a, 'description');
		}
	}

	for (const ref of childrenOf(profile, 'references')) {
		for (const f of ['author_position', 'text']) {
			overlay(tr, 'reference', ref, f);
		}
	}

	// A variant's wording is translated on its OWN key, not on the field it can
	// stand in for — the field's key holds the translation of the default. See
	// server/profile/field-variants.ts for why replacing one has to bring its
	// own language with it.
	for (const v of childrenOf(profile, 'field_variants')) {
		overlay(tr, 'profile_field_variant', v, 'value');
	}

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
		case 'work_experience_project_achievement':
			return (
				(
					await db
						.select({ id: work_experience_project_achievements.id })
						.from(work_experience_project_achievements)
						.innerJoin(
							work_experience_projects,
							eq(
								work_experience_project_achievements.work_experience_project_id,
								work_experience_projects.id
							)
						)
						.innerJoin(
							work_experiences,
							eq(work_experience_projects.work_experience_id, work_experiences.id)
						)
						.where(
							and(
								eq(work_experience_project_achievements.id, id),
								eq(work_experiences.profile_id, profileId)
							)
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
 * Batch variant of {@link isEntityOwned}: the set of owned entity ids per type
 * for a profile (one query per entity type, independent of how many rows are being saved).
 * Used by the overview page which writes many fields at once.
 */
export async function loadOwnedEntityIds(profileId: number): Promise<Record<string, Set<number>>> {
	const [we, wea, wep, wepa, cats, edu, sp, spa, langs, refs] = await Promise.all([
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
			.select({ id: work_experience_project_achievements.id })
			.from(work_experience_project_achievements)
			.innerJoin(
				work_experience_projects,
				eq(
					work_experience_project_achievements.work_experience_project_id,
					work_experience_projects.id
				)
			)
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
		work_experience_project_achievement: new Set(wepa.map((r) => r.id)),
		tech_skill_category: new Set(cats.map((r) => r.id)),
		education: new Set(edu.map((r) => r.id)),
		side_project: new Set(sp.map((r) => r.id)),
		side_project_achievement: new Set(spa.map((r) => r.id)),
		language: new Set(langs.map((r) => r.id)),
		reference: new Set(refs.map((r) => r.id))
	};
}

/** Longer fields get a textarea in the editor; the rest a single-line input. */
const MULTILINE_FIELDS = new Set([
	'summary',
	'description',
	'note',
	'about_me_text',
	'business_activities',
	// A reference is a paragraph someone else wrote; `text` is translatable on
	// no other entity, so this does not widen anything else.
	'text'
]);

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
			multiline: MULTILINE_FIELDS.has(f.field)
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
			const projectLabel = name || `Project ${i + 1}`;
			pushRows(rows, 'work_experience_project', Number(p.id), p, projectLabel);
			childrenOf(p, 'achievements').forEach((a, j) => {
				const base = String(a?.description ?? '');
				if (!base.trim() || a.id === undefined) return;
				rows.push({
					entity: 'work_experience_project_achievement',
					id: a.id,
					field: 'description',
					label: `${projectLabel} — Achievement ${j + 1}`,
					base,
					multiline: true
				});
			});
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
	const employerOf = new Map(
		childrenOf(profile, 'work_experiences').map((we) => [
			we.id,
			typeof we.name === 'string' ? we.name : ''
		])
	);
	const variantRows: TranslatableRow[] = [];
	for (const v of childrenOf(profile, 'field_variants')) {
		const base = String(v?.value ?? '');
		if (!base.trim() || v.id === undefined) continue;
		const roleId = typeof v.work_experience_id === 'number' ? v.work_experience_id : null;
		const field = variantFieldLabel(
			roleId === null ? 'profile' : 'work_experience',
			String(v.field ?? '')
		);
		const employer = roleId === null ? '' : (employerOf.get(roleId) ?? '');
		variantRows.push({
			entity: 'profile_field_variant',
			id: v.id,
			field: 'value',
			label: `${employer ? `${field} at ${employer}` : field} — ${v.label || 'Alternative'}`,
			base,
			// A title is one line; the profile's prose fields are not.
			multiline: roleId === null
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
