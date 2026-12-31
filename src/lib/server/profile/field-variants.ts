/**
 * Server-side loader, tree applier and writer for alternative field wordings.
 *
 * `loadFieldVariants` loads the wordings one version prints — its own picks and
 * the ones it inherits from the versions it builds on — and `applyFieldVariants`
 * overwrites those fields on a loaded profile tree in place, the same trick
 * applyTranslations uses, so no renderer needs to know this exists.
 *
 * ORDER. Two overlays write to the same fields, and the order is a rule rather
 * than a preference:
 *
 *     applyTranslations  →  applyFieldVariants
 *
 * Translations first because they are the language of the DEFAULT value; a
 * variant that replaces it must therefore replace the translated text too, and
 * carry its own translation to stay in-language — which is why the variant's
 * `value` is itself a translatable field keyed on the variant's id (see
 * resume-translations.ts) rather than on `profile.summary`. Reusing the field's
 * key would mean the Dutch document silently printed the default summary while
 * the English one printed the variant, and nothing would report it.
 *
 * There was a third overlay after these two, a value per presentation template
 * that beat both. It is gone: what a field says is the version's decision,
 * and a template can only name one of the field's own wordings as its
 * default for a field the version leaves alone (`withTemplateDefaults`). See
 * $lib/field-variants.ts for the vocabulary and for the rule that picks.
 */

import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import {
	presentation_templates,
	profile_field_variant_templates,
	profile_field_variants,
	profile_translations,
	profile_version_overrides,
	profile_versions,
	profiles
} from '#lib/server/db/schema.ts';
import { PROFILE_INCLUDE } from '#lib/server/profile/default.ts';
import { isEntityOwned } from '#lib/server/profile/translations.ts';
import { forEachTextField, type TextNode } from '#lib/profile-text-fields.ts';
import {
	FIELD_VARIANT_ENTITY,
	FIELD_VARIANT_VALUE,
	describeWordings,
	isVariantField,
	resolveWordings,
	toFieldVariant,
	variantFieldLabel,
	variantTargetKey,
	variantsForTarget,
	withTemplateDefaults,
	type FieldVariant,
	type VariantEntity,
	type VariantTarget,
	type WordingPickRow,
	type WordingState
} from '#lib/field-variants.ts';
import { BASE_LOCALE } from '#lib/resume-translations.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { versionChain } from '#lib/server/profile/skill-words.ts';
import type { Translator } from '#lib/server/profile/translations.ts';

export interface FieldVariants {
	/** The version these picks belong to, or null when nothing is picked. */
	versionId: number | null;
	/** Nothing to apply; the applier short-circuits. */
	isEmpty: boolean;
	/** The picked wording for one field of one item, or `base` when the default stands. */
	value: (entity: string, entityId: number, field: string, base: string | null) => string | null;
	/** Which variant won each target (keyed by `variantTargetKey`), for the review diff. */
	picked: Map<string, FieldVariant>;
}

/** No version, or a version that picks nothing. */
export const NO_FIELD_VARIANTS: FieldVariants = {
	versionId: null,
	isEmpty: true,
	value: (_entity, _entityId, _field, base) => base,
	picked: new Map()
};

const VARIANT_COLUMNS = {
	id: profile_field_variants.id,
	profile_id: profile_field_variants.profile_id,
	entity_type: profile_field_variants.entity_type,
	entity_id: profile_field_variants.entity_id,
	field: profile_field_variants.field,
	label: profile_field_variants.label,
	value: profile_field_variants.value,
	note: profile_field_variants.note,
	sort: profile_field_variants.sort,
	version_id: profile_field_variants.version_id
};

/**
 * The wordings a profile holds, in editor order: the ones any version can pick,
 * and with `ofVersions` also the text written for those versions alone. Without
 * it that text would be offered to, and picked for, jobs it was not written for.
 */
export async function listFieldVariants(
	profileId: number,
	{ ofVersions = [] }: { ofVersions?: number[] } = {}
): Promise<FieldVariant[]> {
	const shared = isNull(profile_field_variants.version_id);
	const rows = await db
		.select(VARIANT_COLUMNS)
		.from(profile_field_variants)
		.where(
			and(
				eq(profile_field_variants.profile_id, profileId),
				ofVersions.length > 0
					? or(shared, inArray(profile_field_variants.version_id, ofVersions))
					: shared
			)
		)
		.orderBy(asc(profile_field_variants.sort), asc(profile_field_variants.id));
	return rows.map(toFieldVariant);
}

/**
 * A version and everything it builds on, nearest first.
 *
 * Walked by the same function a version's skill words are (`versionChain`), so
 * "the version being viewed beats the one it builds on" means one thing for a
 * word and for a wording. The versions are read for the whole profile and
 * walked in memory: a profile has a handful, and one query answers a chain of
 * any depth where a query per step would not.
 *
 * A version that is not this profile's has no chain, and so no wordings.
 */
export async function versionChainFor(profileId: number, versionId: number): Promise<number[]> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true },
		with: { extension_links: { columns: { extended_id: true } } }
	});
	return versionChain(versions, versionId);
}

/** Every wording decision the given versions hold. */
export async function wordingRowsFor(versionIds: number[]): Promise<WordingPickRow[]> {
	if (versionIds.length === 0) return [];
	return db
		.select({
			id: profile_version_overrides.id,
			version_id: profile_version_overrides.version_id,
			entity_id: profile_version_overrides.entity_id,
			action: profile_version_overrides.action,
			source: profile_version_overrides.source,
			reason: profile_version_overrides.reason
		})
		.from(profile_version_overrides)
		.where(
			and(
				inArray(profile_version_overrides.version_id, versionIds),
				eq(profile_version_overrides.entity_type, OVERRIDE_ENTITIES.fieldVariant)
			)
		);
}

/**
 * The wordings a document template uses by default, of this profile.
 *
 * Joined to the wordings so the profile check comes with the read: the
 * template id is the URL's, and a template of another profile names nothing
 * here.
 */
export async function templateDefaultVariants(
	profileId: number,
	templateId: number
): Promise<FieldVariant[]> {
	const rows = await db
		.select(VARIANT_COLUMNS)
		.from(profile_field_variant_templates)
		.innerJoin(
			profile_field_variants,
			eq(profile_field_variant_templates.variant_id, profile_field_variants.id)
		)
		.where(
			and(
				eq(profile_field_variant_templates.template_id, templateId),
				eq(profile_field_variants.profile_id, profileId)
			)
		);
	return rows.map(toFieldVariant);
}

/** Every (wording, template) default of a profile, for the editor. */
export async function listTemplateDefaults(
	profileId: number
): Promise<{ variant_id: number; template_id: number }[]> {
	return db
		.select({
			variant_id: profile_field_variant_templates.variant_id,
			template_id: profile_field_variant_templates.template_id
		})
		.from(profile_field_variant_templates)
		.innerJoin(
			profile_field_variants,
			eq(profile_field_variant_templates.variant_id, profile_field_variants.id)
		)
		.where(eq(profile_field_variants.profile_id, profileId));
}

/** One of a profile's versions, as the wording editor lists it. */
export interface WordingVersion {
	id: number;
	name: string;
	/** Set on a version tailored to one application; null is the library. */
	application_id: number | null;
}

/**
 * One version printing one wording: by its own pick (`from` null), or by the
 * pick of a version it builds on (`from` that version's id).
 */
export interface WordingUse {
	variant_id: number;
	version_id: number;
	from: number | null;
}

/**
 * Which version prints which wording, for every version of a profile: the
 * other direction of `wordingStatesFor`, so a wording can say where it is used
 * without the applicant opening every version.
 *
 * Template defaults are left out on purpose. A version is not tied to a
 * template (one is chosen when the document is viewed or exported), so "used
 * by this version" can only mean what the version itself decides; the field
 * says which templates a wording is the default in separately.
 *
 * One query for the versions, one for every pick: the chains are walked in
 * memory, as `loadFieldVariants` does, so the cost does not grow per version.
 */
export async function listWordingUses(
	profileId: number,
	variants?: FieldVariant[]
): Promise<{ versions: WordingVersion[]; uses: WordingUse[] }> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true, name: true, application_id: true, sort: true },
		with: { extension_links: { columns: { extended_id: true } } },
		orderBy: [asc(profile_versions.sort), asc(profile_versions.id)]
	});
	const listed = versions.map((v) => ({
		id: v.id,
		name: v.name?.trim() || 'Untitled version',
		application_id: v.application_id ?? null
	}));
	if (versions.length === 0) return { versions: listed, uses: [] };

	const rows = await wordingRowsFor(versions.map((v) => v.id));
	if (rows.length === 0) return { versions: listed, uses: [] };

	const all = variants ?? (await listFieldVariants(profileId));
	const uses: WordingUse[] = [];
	for (const version of versions) {
		const chain = versionChain(versions, version.id);
		const own = rows.filter((r) => chain.includes(r.version_id));
		for (const pick of resolveWordings(chain, own, all).values()) {
			uses.push({
				variant_id: pick.variant.id,
				version_id: version.id,
				from: pick.versionId === version.id ? null : pick.versionId
			});
		}
	}
	return { versions: listed, uses };
}

/**
 * Load the wordings one document prints into an in-memory resolver.
 *
 * The version's own picks and the ones it inherits: a job's version built on a
 * library version prints the title that library version picked unless it picks
 * one itself, which is what its items have always done (see
 * ProfileDisplay/profile-filter.ts). Which of several decisions stands is
 * `resolveWordings` in $lib/field-variants.ts. Then, for a field the version
 * left alone, the wording the document's template uses by default
 * (`withTemplateDefaults`); the built-in template, `templateId` null, has none.
 *
 * `profileId` is not decoration: the picks are ids supplied by whatever wrote
 * the override rows, so the variant query is scoped to the profile as well.
 * A row naming another profile's variant resolves to nothing rather than to
 * that profile's prose.
 *
 * A translator is taken rather than a locale because the caller has already
 * built one, and because a variant's translation is looked up by the variant's
 * own id — a second resolver would have to re-query for the same locale.
 */
export async function loadFieldVariants(
	profileId: number,
	versionId: number | null | undefined,
	translator?: Translator,
	templateId?: number | null
): Promise<FieldVariants> {
	if (!versionId && !templateId) return NO_FIELD_VARIANTS;

	// Every wording decision on any of this profile's versions, before the
	// chain is known. Most profiles have none, and this way a document that uses
	// no wordings costs one query here, as it did before versions inherited.
	const everyRow = versionId
		? await db
				.select({
					id: profile_version_overrides.id,
					version_id: profile_version_overrides.version_id,
					entity_id: profile_version_overrides.entity_id,
					action: profile_version_overrides.action,
					source: profile_version_overrides.source,
					reason: profile_version_overrides.reason
				})
				.from(profile_version_overrides)
				.innerJoin(profile_versions, eq(profile_version_overrides.version_id, profile_versions.id))
				.where(
					and(
						eq(profile_versions.profile_id, profileId),
						eq(profile_version_overrides.entity_type, OVERRIDE_ENTITIES.fieldVariant)
					)
				)
		: [];
	const defaults = templateId ? await templateDefaultVariants(profileId, templateId) : [];
	if (everyRow.length === 0 && defaults.length === 0) return NO_FIELD_VARIANTS;

	const chain = versionId && everyRow.length > 0 ? await versionChainFor(profileId, versionId) : [];
	const rows = everyRow.filter((r) => chain.includes(r.version_id));

	const variants =
		rows.length > 0
			? (
					await db
						.select(VARIANT_COLUMNS)
						.from(profile_field_variants)
						.where(
							and(
								eq(profile_field_variants.profile_id, profileId),
								inArray(profile_field_variants.id, [...new Set(rows.map((r) => r.entity_id))])
							)
						)
				).map(toFieldVariant)
			: [];

	const resolved = resolveWordings(chain, rows, variants);
	const picked = withTemplateDefaults(
		new Map([...resolved].map(([key, pick]) => [key, pick.variant])),
		defaults,
		chain,
		rows
	);
	if (picked.size === 0) return NO_FIELD_VARIANTS;

	return {
		versionId: versionId ?? null,
		isEmpty: false,
		value: (entity, entityId, field, base) => {
			const variant = picked.get(variantTargetKey(entity, entityId, field));
			if (!variant) return base;
			// The variant's own translation, not the field's — the field's is the
			// translation of the default this is replacing.
			return (
				translator?.t(FIELD_VARIANT_ENTITY, variant.id, FIELD_VARIANT_VALUE, variant.value) ??
				variant.value
			);
		},
		picked
	};
}

/**
 * What a field and its wordings say in other languages: by wording, the text by
 * language. `null` is the field's own text.
 */
export type WordingTranslations = Map<number | null, Map<string, string>>;

export async function wordingTranslations(
	profileId: number,
	target: VariantTarget,
	variantIds: number[]
): Promise<WordingTranslations> {
	const { entity_type, entity_id, field, locale, value } = profile_translations;
	const own = and(
		eq(entity_type, target.entity),
		eq(entity_id, target.entityId),
		eq(field, target.field)
	);
	const rows = await db
		.select({ entity_type, entity_id, locale, value })
		.from(profile_translations)
		.where(
			and(
				eq(profile_translations.profile_id, profileId),
				variantIds.length > 0
					? or(
							own,
							and(
								eq(entity_type, FIELD_VARIANT_ENTITY),
								inArray(entity_id, variantIds),
								eq(field, FIELD_VARIANT_VALUE)
							)
						)
					: own
			)
		);
	const texts: WordingTranslations = new Map();
	for (const row of rows) {
		const id = row.entity_type === FIELD_VARIANT_ENTITY ? row.entity_id : null;
		texts.set(id, (texts.get(id) ?? new Map()).set(row.locale, row.value));
	}
	return texts;
}

/** What one of them prints in a language: its translation, or else its English text. */
export function wordingIn(
	texts: WordingTranslations,
	{ id, value }: { id: number | null; value: string },
	locale: string
): string {
	return texts.get(id)?.get(locale) ?? value;
}

/**
 * The languages in which a version's own text says something the field's other
 * texts don't. Written on a Dutch document, it has the usual text in English.
 */
function languagesWritten(
	texts: WordingTranslations,
	text: { id: number; value: string },
	others: { id: number | null; value: string }[]
): string[] {
	return [BASE_LOCALE, ...(texts.get(text.id)?.keys() ?? [])].filter((locale) => {
		const says = wordingIn(texts, text, locale);
		return !others.some((other) => wordingIn(texts, other, locale) === says);
	});
}

/**
 * Every printed target of a profile worth listing, with what one version says
 * for each — the list both pickers render (the version page and the job's
 * document panel).
 *
 * `versionId` null describes the plain, version-less document. The profile is
 * loaded whole (PROFILE_INCLUDE), the tree the documents render, because a
 * wording can be on any of its rows and the pickers say which row each is on.
 */
export async function wordingStatesFor(
	profileId: number,
	versionId: number | null
): Promise<WordingState[]> {
	const chain = versionId ? await versionChainFor(profileId, versionId) : [];
	const [profile, variants] = await Promise.all([
		db.query.profiles.findFirst({ where: eq(profiles.id, profileId), with: PROFILE_INCLUDE }),
		listFieldVariants(profileId, { ofVersions: chain })
	]);
	if (!profile) return [];

	const rows = await wordingRowsFor(chain);
	// Only the versions it builds on need a name, to say where an inherited pick
	// comes from; a version that builds on nothing skips the query.
	const named =
		chain.length > 1
			? await db
					.select({ id: profile_versions.id, name: profile_versions.name })
					.from(profile_versions)
					.where(
						and(eq(profile_versions.profile_id, profileId), inArray(profile_versions.id, chain))
					)
			: [];

	const templateDefaults = await db
		.select({
			variant_id: profile_field_variant_templates.variant_id,
			template: presentation_templates.name
		})
		.from(profile_field_variant_templates)
		.innerJoin(
			presentation_templates,
			eq(profile_field_variant_templates.template_id, presentation_templates.id)
		)
		.where(eq(presentation_templates.profile_id, profileId))
		.orderBy(asc(presentation_templates.sort), asc(presentation_templates.name));

	const states = describeWordings({
		profile: profile as unknown as TextNode,
		variants,
		versionId,
		chain,
		rows,
		versionNames: new Map(named.map((v) => [v.id, v.name ?? 'another version'])),
		templateDefaults
	});
	for (const state of states) {
		const written = state.options.filter((option) => option.onlyHere);
		if (written.length === 0) continue;
		const ids = state.options.map((option) => option.id);
		const texts = await wordingTranslations(profileId, state, ids);
		const others = [
			{ id: null, value: state.own },
			...state.options.filter((option) => !option.onlyHere)
		];
		for (const option of written) option.languages = languagesWritten(texts, option, others);
	}
	return states;
}

/**
 * Apply a version's picked wordings to a loaded profile tree, mutating it in
 * place. Every field that can have a wording is visited where
 * $lib/profile-text-fields.ts says it sits, so a new kind of row needs nothing
 * here.
 */
export function applyFieldVariants<T>(profile: T, variants: FieldVariants): T {
	if (variants.isEmpty || !profile) return profile;

	// Generic in the tree it is handed so call sites keep their own profile
	// type. One cast here, none at the routes that call it.
	forEachTextField(profile as unknown as TextNode, ({ entity, id, field, row }) => {
		const entityId = Number(id);
		if (!Number.isInteger(entityId) || !isVariantField(entity, field)) return;
		const base = row[field];
		row[field] = variants.value(entity, entityId, field, typeof base === 'string' ? base : null);
	});
	return profile;
}

/**
 * The profile tree with its alternative wordings removed, for anything that
 * hands it to a browser.
 *
 * The variants are in the tree (see PROFILE_INCLUDE) because the auto-translate
 * walk needs them server-side. But a SvelteKit `load` serialises whatever it
 * returns into the page, so leaving them on meant every public resume and CV
 * shipped the applicant's OTHER wordings to anyone who opened the page source —
 * including an anonymous visitor, and including wordings no version had
 * picked. The alternative you did not send is exactly the one you did not want
 * that reader to have.
 *
 * Applied AFTER applyFieldVariants: the fields have already taken their values
 * by then, so removing the source list changes nothing about what renders.
 */
export function withoutFieldVariants<T>(profile: T): T {
	if (!profile || typeof profile !== 'object') return profile;
	const rest = { ...(profile as Record<string, unknown>) };
	delete rest.field_variants;
	return rest as T;
}

/**
 * Confirm a variant belongs to a profile before a version picks it or an edit
 * touches it.
 *
 * Every write path takes the id from the client, and the render side reads
 * picks back by id, so an unchecked write is one user printing another's prose.
 */
export async function isVariantOwned(variantId: number, profileId: number): Promise<boolean> {
	const row = await db
		.select({ id: profile_field_variants.id })
		.from(profile_field_variants)
		.where(
			and(
				eq(profile_field_variants.id, variantId),
				eq(profile_field_variants.profile_id, profileId)
			)
		)
		.limit(1);
	return row.length > 0;
}

/**
 * Confirm the row a wording is being written for belongs to a profile.
 *
 * The target's id comes from the client like every other id here. A field of
 * the profile is addressed by the profile's own id; any other row by its own.
 * The same check a translation's write makes, since a wording can be on any
 * row a translation can.
 */
export async function isVariantTargetOwned(
	profileId: number,
	entity: VariantEntity,
	entityId: number
): Promise<boolean> {
	return isEntityOwned(entity, entityId, profileId);
}

/**
 * The text a field of one of the profile's rows holds now, or null when the
 * profile has no such row. Read off the loaded tree, so any row a wording can
 * be on is found the same way and the profile check comes with it.
 */
export async function ownFieldText(
	profileId: number,
	entity: VariantEntity,
	entityId: number,
	field: string
): Promise<string | null> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		with: PROFILE_INCLUDE
	});
	let found: string | null = null;
	forEachTextField(profile as unknown as TextNode, (site) => {
		if (site.entity !== entity || Number(site.id) !== entityId || site.field !== field) return;
		const value = site.row[field];
		found = typeof value === 'string' ? value : '';
	});
	return found;
}

/**
 * Add one alternative wording to a target's list.
 *
 * A library row, not a decision: nothing prints it until a version picks it.
 * The caller has confirmed the target belongs to the profile (see
 * `isVariantTargetOwned`) and that the field is one that can have variants.
 *
 * Appended, not inserted: order among a target's variants is cosmetic (the
 * pickers list them), so a new one going last is the least surprising place
 * and needs no renumbering of the others.
 */
export async function createFieldVariant(opts: {
	profileId: number;
	entity: VariantEntity;
	entityId: number;
	field: string;
	label: string;
	value: string;
	note?: string | null;
	/** Set for text that belongs to one version alone. */
	versionId?: number;
}): Promise<FieldVariant> {
	const { profileId, entity, entityId, field } = opts;
	const siblings = variantsForTarget(await listFieldVariants(profileId), entity, entityId, field);
	const nextSort = siblings.reduce((max, v) => Math.max(max, v.sort ?? 0), -1) + 1;

	const now = new Date();
	const [row] = await db
		.insert(profile_field_variants)
		.values({
			profile_id: profileId,
			entity_type: entity,
			entity_id: entityId,
			field,
			label: opts.label.trim(),
			value: opts.value.trim(),
			note: opts.note?.trim() || null,
			sort: nextSort,
			version_id: opts.versionId ?? null,
			date_created: now,
			date_updated: now
		})
		.returning(VARIANT_COLUMNS);
	return toFieldVariant(row);
}

/** Change the text written for one version: editing it again is not another wording. */
export async function rewriteVersionText(variantId: number, value: string): Promise<void> {
	await db
		.update(profile_field_variants)
		.set({ value: value.trim(), date_updated: new Date() })
		.where(eq(profile_field_variants.id, variantId));
}

/** Drop the text written for one version; its picks go with it, by trigger. */
export async function deleteVersionText(variantId: number): Promise<void> {
	await db
		.delete(profile_field_variants)
		.where(
			and(eq(profile_field_variants.id, variantId), isNotNull(profile_field_variants.version_id))
		);
}

/**
 * Set — or clear — the wording one version prints for one target.
 *
 * Stored as `profile_version_overrides` rows rather than in a table of its own
 * (see the entity's entry in $lib/version-overrides.ts for why). The rule the
 * schema cannot enforce is enforced here: a field holds one value, so setting a
 * wording REPLACES whatever this version had said about the target.
 *
 * `variantId: null` means the profile's own value. On a version that builds on
 * nothing, and a field no template has a default for, that is the absence of
 * a row, as it always was. Otherwise saying nothing would print the inherited
 * pick or the template's default, so each of those is taken back off here
 * with an exclude — the same row "hide this item on this job" writes about an
 * item the base prints. A wording a tailoring run had picked on this version is
 * taken off the same way: without a row, the next run would pick it again.
 *
 * Written as the applicant's own decision ('user'), so a regeneration of a
 * tailored version leaves it standing.
 *
 * The caller has confirmed that the version and the target belong to the
 * profile. This confirms the variant belongs to the target, and returns false
 * without writing when it does not: a pick naming another field's variant
 * would resolve to that other field at render time.
 */
export function setVersionWording(opts: {
	profileId: number;
	versionId: number;
	entity: VariantEntity;
	entityId: number;
	field: string;
	variantId: number | null;
	/** Why, for the review. Defaults to "you chose this … for this version". */
	reason?: string;
}): Promise<boolean> {
	return inDirectTransaction(async () => {
		// A tailoring run writing its choices waits for this, or this for it.
		await db
			.select({ id: profile_versions.id })
			.from(profile_versions)
			.where(eq(profile_versions.id, opts.versionId))
			.for('update');
		return writeVersionWording(opts);
	});
}

async function writeVersionWording(
	opts: Parameters<typeof setVersionWording>[0]
): Promise<boolean> {
	const { profileId, versionId, entity, entityId, field, variantId } = opts;

	const targetVariants = variantsForTarget(
		await listFieldVariants(profileId, { ofVersions: [versionId] }),
		entity,
		entityId,
		field
	);
	const targetIds = targetVariants.map((v) => v.id);
	if (variantId !== null && !targetIds.includes(variantId)) return false;

	const pickedByRun =
		variantId === null && targetIds.length > 0
			? (await wordingRowsFor([versionId]))
					.filter(
						(r) => r.action === 'include' && r.source !== 'user' && targetIds.includes(r.entity_id)
					)
					.map((r) => r.entity_id)
			: [];

	// Clear what this version said about the target first, in every branch.
	// Setting one is a replacement, not an addition, and choosing the profile's
	// own value is the same statement with nothing after it.
	if (targetIds.length > 0) {
		await db
			.delete(profile_version_overrides)
			.where(
				and(
					eq(profile_version_overrides.version_id, versionId),
					eq(profile_version_overrides.entity_type, OVERRIDE_ENTITIES.fieldVariant),
					inArray(profile_version_overrides.entity_id, targetIds)
				)
			);
	}

	const what = variantFieldLabel(entity, field).toLowerCase();
	const now = new Date();
	const row = (id: number, action: 'include' | 'exclude', reason: string) => ({
		version_id: versionId,
		entity_type: OVERRIDE_ENTITIES.fieldVariant,
		entity_id: id,
		action,
		reason,
		source: 'user',
		date_created: now,
		date_updated: now
	});

	if (variantId !== null) {
		await db
			.insert(profile_version_overrides)
			.values(row(variantId, 'include', opts.reason ?? `you chose this ${what} for this version`));
		return true;
	}

	if (targetIds.length === 0) return true;
	// Everything that would otherwise speak for the field on this version: a
	// wording a version it builds on picked, one a run picked here, and one a
	// template uses by default. Each gets "not this one here".
	const inherited = (await versionChainFor(profileId, versionId)).slice(1);
	const pickedAbove =
		inherited.length > 0
			? (await wordingRowsFor(inherited))
					.filter((r) => r.action === 'include' && targetIds.includes(r.entity_id))
					.map((r) => r.entity_id)
			: [];
	const templateDefaults = (
		await db
			.select({ id: profile_field_variant_templates.variant_id })
			.from(profile_field_variant_templates)
			.where(inArray(profile_field_variant_templates.variant_id, targetIds))
	).map((r) => r.id);
	const silenced = new Set([...pickedAbove, ...pickedByRun, ...templateDefaults]);
	if (silenced.size === 0) return true;
	await db
		.insert(profile_version_overrides)
		.values(
			[...silenced].map((id) =>
				row(id, 'exclude', opts.reason ?? `you chose your own ${what} for this version`)
			)
		);
	return true;
}

/**
 * Set the templates a wording is the default in, replacing the ones it was.
 *
 * A field holds one value, so a template has at most one default per field:
 * naming this wording for a template takes the template off any other wording
 * of the same field. Only the profile's own document templates are accepted;
 * a portfolio theme is not a document, and the ids are the client's.
 *
 * Returns false without writing when the wording is not this profile's.
 */
export async function setWordingTemplates(opts: {
	profileId: number;
	variantId: number;
	templateIds: number[];
}): Promise<boolean> {
	const { profileId, variantId } = opts;
	const all = await listFieldVariants(profileId);
	const variant = all.find((v) => v.id === variantId);
	if (!variant) return false;

	const wanted = [...new Set(opts.templateIds)];
	const owned = wanted.length
		? (
				await db
					.select({ id: presentation_templates.id })
					.from(presentation_templates)
					.where(
						and(
							eq(presentation_templates.profile_id, profileId),
							eq(presentation_templates.kind, 'document'),
							inArray(presentation_templates.id, wanted)
						)
					)
			).map((t) => t.id)
		: [];

	await db
		.delete(profile_field_variant_templates)
		.where(eq(profile_field_variant_templates.variant_id, variantId));
	if (owned.length === 0) return true;

	const siblings = variantsForTarget(all, variant.entity, variant.entity_id, variant.field)
		.map((v) => v.id)
		.filter((id) => id !== variantId);
	if (siblings.length > 0) {
		await db
			.delete(profile_field_variant_templates)
			.where(
				and(
					inArray(profile_field_variant_templates.variant_id, siblings),
					inArray(profile_field_variant_templates.template_id, owned)
				)
			);
	}
	const now = new Date();
	await db.insert(profile_field_variant_templates).values(
		owned.map((templateId) => ({
			variant_id: variantId,
			template_id: templateId,
			date_created: now
		}))
	);
	return true;
}
