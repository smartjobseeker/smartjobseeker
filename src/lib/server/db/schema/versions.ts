/**
 * Resume versions, what each one changes, and the templates and links they are shown through.
 */
import {
	check,
	foreignKey,
	index,
	integer,
	json,
	jsonb,
	pgTable,
	primaryKey,
	type PgTableExtraConfigValue,
	serial,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { applications } from './applications';
import { profiles } from './profile';
import { tech_skills, tech_skill_categories } from './skills';
import { media_renditions, files } from './files';

export const profile_tokens = pgTable(
	'profile_tokens',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('published').notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		token: varchar({ length: 255 }).notNull(),
		token_hash: varchar({ length: 255 }).notNull(),
		profile_version: integer().notNull(),
		visit_count: integer().default(0).notNull(),
		visit_limit: integer(),
		expires_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		notes: text(),
		last_accessed_at: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		format: varchar({ length: 20 }).default('resume').notNull(),
		view_mode: varchar({ length: 10 }).default('html').notNull()
	},
	(table) => [
		uniqueIndex('profile_tokens_token_hash_unique').using(
			'btree',
			table.token_hash.asc().nullsLast()
		),
		uniqueIndex('profile_tokens_token_unique').using('btree', table.token.asc().nullsLast()),
		// A link goes with the version it opens. Until 0123 nothing tied the two
		// together, so deleting a version, a profile or an account left its links
		// behind, name and notes included.
		foreignKey({
			columns: [table.profile_version],
			foreignColumns: [profile_versions.id],
			name: 'profile_tokens_profile_version_foreign'
		}).onDelete('cascade')
	]
);

export const profile_versions = pgTable(
	'profile_versions',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		slug: varchar({ length: 255 }),
		name: text(),
		profile_id: integer().notNull(),
		toggles: json(),
		preview_links: text(),
		/**
		 * Set when this version belongs to ONE application — a version tailored to
		 * that job, generated and then adjusted, rather than one the applicant
		 * curates by hand and reuses. Null is the library.
		 *
		 * Same table as library versions on purpose: a version is consumed by the
		 * public routes, share tokens, PDF export, the extension chain, the filter
		 * and the editor, and a parallel table would duplicate every one of them.
		 * The separation the user actually wants is a LISTING concern — every list
		 * of "your versions" filters `IS NULL`, and the application's own page is
		 * the one place its tailored version appears.
		 */
		application_id: integer()
	},
	(table): PgTableExtraConfigValue[] => [
		index('profile_versions_application_idx').on(table.application_id),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'profile_versions_application_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_versions_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Multi-language export overlays. English stays canonical in each entity's own
 * columns; this sidecar holds only non-English translations — one row per
 * (entity_type, entity_id, field, locale). Sparse and additive: a missing row
 * falls back to the English base at render time. The translatable-field
 * vocabulary lives in resume-translations.ts.
 *
 * `entity_id` is no foreign key, since one table serves eleven kinds of row; a
 * row's translations go with it through the delete trigger described on
 * `profile_version_overrides`.
 */
export const profile_translations = pgTable(
	'profile_translations',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		entity_type: varchar({ length: 64 }).notNull(),
		entity_id: integer().notNull(),
		field: varchar({ length: 64 }).notNull(),
		locale: varchar({ length: 16 }).notNull(),
		value: text().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table): PgTableExtraConfigValue[] => [
		uniqueIndex('profile_translations_key').on(
			table.profile_id,
			table.entity_type,
			table.entity_id,
			table.field,
			table.locale
		),
		index('profile_translations_lookup').on(table.profile_id, table.locale),
		// For the delete trigger, which knows the row but not its profile.
		index('profile_translations_entity_idx').on(table.entity_type, table.entity_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_translations_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * RETIRED. Nothing reads or writes this table since the `role_wordings`
 * migration; it is kept until its removal is decided, and holds what it held
 * on that day.
 *
 * It was one forced value per presentation template for a role's position
 * ("on this template this role is Senior Engineer"), applied last, over everything
 * else. A template is how a document looks, and what a title should say turned
 * out to depend on the job: every document sent in the one template that used
 * this had a version of its own, and all of them shared the one value, so
 * setting it for today's job rewrote the title on every earlier document in
 * that template.
 *
 * `profile_field_variants` answers the same question the right way round: a
 * list of alternatives per field, and a version picks one. That migration
 * copied every row here into the list of the role it was written for, and put
 * the pick on the documents that had been sent in its template.
 */
export const profile_template_overrides = pgTable(
	'profile_template_overrides',
	{
		id: serial().primaryKey().notNull(),
		template_id: integer().notNull(),
		entity_type: varchar({ length: 64 }).notNull(),
		entity_id: integer().notNull(),
		field: varchar({ length: 64 }).notNull(),
		/** Language this override is written in; the base locale covers the rest. */
		locale: varchar({ length: 16 }).default('en').notNull(),
		value: text().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table): PgTableExtraConfigValue[] => [
		uniqueIndex('profile_template_overrides_key').on(
			table.template_id,
			table.entity_type,
			table.entity_id,
			table.field,
			table.locale
		),
		index('profile_template_overrides_lookup').on(table.template_id, table.locale),
		foreignKey({
			columns: [table.template_id],
			foreignColumns: [presentation_templates.id],
			name: 'profile_template_overrides_template_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Alternative wordings for a text field: the profile's summary, a role's
 * position, a project's description, an achievement. Any field that can be
 * translated can carry them ($lib/field-variants.ts).
 *
 * Every other kind of tailoring this product does is a filter: an item's `tags`
 * decide which documents it belongs on, and `profile_version_overrides` decide
 * which of them one job's version prints and in what order. None of that can
 * reach a single column. There is exactly one `profiles.summary` and one
 * `work_experiences.position`, so the only way to say a different thing to a
 * backend team than to an agency was to edit the profile before each send and
 * edit it back afterwards.
 *
 * So: the column stays the default, and these are the alternatives to it. A
 * profile with no rows here renders exactly as it did — absence means "use the
 * profile's own value", which is also what a version says by simply not
 * picking one.
 *
 * Which one a version uses is NOT stored here, because it is not a property of
 * the variant: the same variant can be picked by several versions. That
 * decision is a `profile_version_overrides` row naming this table's entity type
 * (see $lib/version-overrides.ts), which buys the `reason` and `source` columns
 * a generated pick needs and the cascade that cleans it up.
 *
 * `note` is what the tailoring run matches against. A variant's own prose says
 * what the applicant is; the note says when to reach for it ("agency and
 * consultancy roles"), which is the part a job description can be compared to.
 *
 * Whose field it is: (`entity_type`, `entity_id`, `field`), named exactly as
 * `profile_translations` names the same field. It was one foreign key column
 * per kind of item until migration 0139, for the cascade: a wording that
 * outlived its role would be offered, translated, exported and scored against
 * jobs for a role that is gone. The sidecar trigger (`delete_entity_sidecars`,
 * migration 0076) gives soft references the same guarantee, so a deleted row
 * takes its wordings with it, and the wordings' own trigger then takes their
 * picks and translations. A field of the profile is (`profile`, profile id),
 * and goes with the profile through `profile_id`.
 */
export const profile_field_variants = pgTable(
	'profile_field_variants',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** The kind of row whose field this varies, as `profile_translations.entity_type`. */
		entity_type: varchar({ length: 64 }).notNull(),
		/** That row's id; the profile's own id for a field of the profile. */
		entity_id: integer().notNull(),
		/** The column this varies. Vocabulary: $lib/resume-translations.ts. */
		field: varchar({ length: 64 }).notNull(),
		/** What the applicant calls it in the picker ("Backend-leaning"). */
		label: varchar({ length: 255 }).notNull(),
		value: text().notNull(),
		/** When to use it, in the applicant's words. Read by the tailoring run. */
		note: text(),
		sort: integer(),
		/**
		 * The one version it was written for: text edited on a job's own document,
		 * which is that document's and goes with it. Null is a wording of the
		 * profile's, for any version to pick.
		 */
		version_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table): PgTableExtraConfigValue[] => [
		index('profile_field_variants_version_idx').on(table.version_id),
		foreignKey({
			columns: [table.version_id],
			foreignColumns: [profile_versions.id],
			name: 'profile_field_variants_version_foreign'
		}).onDelete('cascade'),
		index('profile_field_variants_lookup').on(table.profile_id, table.field),
		index('profile_field_variants_entity_idx').on(table.entity_type, table.entity_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_field_variants_profile_foreign'
		}).onDelete('cascade')
	]
);

export const profile_version_extensions = pgTable(
	'profile_version_extensions',
	{
		id: serial().primaryKey().notNull(),
		extender_id: integer(),
		extended_id: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.extended_id],
			foreignColumns: [profile_versions.id],
			name: 'profile_version_extensions_extended_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.extender_id],
			foreignColumns: [profile_versions.id],
			name: 'profile_version_extensions_extender_foreign'
		}).onDelete('set null')
	]
);

/**
 * Per-item include/exclude decisions belonging to ONE version — the delta that
 * makes a version job-tailored.
 *
 * The general rule for what a document prints is the item's own `tags` (see
 * $lib/profile-visibility); this is the per-job exception, applied after the tag
 * pass in ProfileDisplay/profile-filter.ts.
 *
 * A sidecar rather than more tags because `tags` is a SHARED column on a shared
 * row: writing `app-45` into every item a tailored version touches accumulates
 * across every application forever, and deleting the version could not clean it
 * — no foreign key reaches inside a json array. Here the cascade does it.
 *
 * `sort` exists because an item's own `sort` is global. Without a per-version
 * one, tailoring could only include and exclude, and "lead with the bullet this
 * job cares about" would be inexpressible.
 *
 * `reason` is not decoration: a resume the applicant cannot audit is one they
 * cannot defend in the room it is read in, so every generated decision carries
 * why. `source` keeps a regeneration from silently overwriting a decision the
 * applicant made by hand.
 *
 * The version is the only foreign key. `entity_id` names a row in whichever
 * table `entity_type` says, so no cascade reaches it when that row goes. A
 * delete trigger on each of those tables does instead
 * (`delete_entity_sidecars`, migration 0076), and clears the row's
 * `profile_translations` with it. That covers every way a row is deleted: the
 * profile editor, a resume import, an assistant's undo, and the cascade from
 * the role a bullet sits under. Before it, each of those paths had to
 * remember, and the skills page did not: 11 overrides were left naming
 * skills and technologies that no longer existed (found 2026-10-11). An entity
 * type added to either vocabulary needs its table's trigger too, which
 * `entity-sidecars.test.ts` checks.
 */
export const profile_version_overrides = pgTable(
	'profile_version_overrides',
	{
		id: serial().primaryKey().notNull(),
		version_id: integer().notNull(),
		/** Entity vocabulary lives in $lib/version-overrides.ts — append-only. */
		entity_type: varchar({ length: 64 }).notNull(),
		entity_id: integer().notNull(),
		/** 'include' | 'exclude' */
		action: varchar({ length: 16 }).notNull(),
		/** Per-version order; null keeps the item's own global `sort`. */
		sort: integer(),
		/** Why this decision was made, shown in the review diff. */
		reason: text(),
		/** 'ai' | 'user' — a regeneration leaves 'user' decisions alone. */
		source: varchar({ length: 16 }).default('ai').notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('profile_version_overrides_item_key').on(
			table.version_id,
			table.entity_type,
			table.entity_id
		),
		// For the delete trigger, which knows the row but not the versions naming it.
		index('profile_version_overrides_entity_idx').on(table.entity_type, table.entity_id),
		foreignKey({
			columns: [table.version_id],
			foreignColumns: [profile_versions.id],
			name: 'profile_version_overrides_version_foreign'
		}).onDelete('cascade')
	]
);

/**
 * A skill name one version prints that no skill on the profile holds: the job's
 * own word for something the applicant has under another name.
 *
 * The application page offers these for the words a job's match credits
 * through a related skill ("Monitoring" through Sentry) while nothing on the
 * profile says them. That used to add a profile skill, which by construction
 * duplicated one the applicant already had and printed on every document. A
 * profile row buys nothing here, since the match already counts the word, so it
 * lives on the one document that wants it and goes when that version goes.
 *
 * Not an override row: an override names an item by id, and this has no item,
 * only the text. See server/profile/skill-words.ts for how it reaches the page.
 */
export const profile_version_skill_words = pgTable(
	'profile_version_skill_words',
	{
		id: serial().primaryKey().notNull(),
		version_id: integer().notNull(),
		/** The skill group it prints in. */
		category_id: integer().notNull(),
		/** The word, spelled the way the job spells it. */
		name: varchar({ length: 255 }).notNull(),
		/** What it stands in for, shown where the applicant reviews the version. */
		reason: text(),
		/**
		 * The skill it prints in front of; null prints it at the end of its group.
		 *
		 * "Before" rather than "after" so that one column says every position:
		 * the start of the group is before its first skill, and the end is null.
		 * A skill rather than an index, so the word stays beside its neighbour
		 * when the group gains or loses a skill.
		 */
		before_skill_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('profile_version_skill_words_name_key').on(table.version_id, table.name),
		index('profile_version_skill_words_category_idx').on(table.category_id),
		index('profile_version_skill_words_before_idx').on(table.before_skill_id),
		foreignKey({
			columns: [table.before_skill_id],
			foreignColumns: [tech_skills.id],
			name: 'profile_version_skill_words_before_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.version_id],
			foreignColumns: [profile_versions.id],
			name: 'profile_version_skill_words_version_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.category_id],
			foreignColumns: [tech_skill_categories.id],
			name: 'profile_version_skill_words_category_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Per-profile presentation templates: how a profile is dressed for an
 * audience. The rendering code is a generic, brand-neutral renderer;
 * everything specific to a template (branding, fonts, uploaded asset file
 * refs, layout rules) lives here in `config` so that no consultancy-specific
 * assets or branding are committed to the repo.
 *
 * `kind` is what the config means. A `document` template dresses a printed
 * resume/CV; a `portfolio` theme dresses the public site. They share this
 * table rather than having one each because the table never interpreted
 * `config` in the first place, and the asset slots below are already keyed by
 * a free-form string for the same reason. What actually hangs off a template
 * id is worth keeping single: the asset rows, the orphan reaper's join
 * (uploads/reap.ts) and the export/import pair.
 * A second table is a second chance to forget the reaper join, which is
 * precisely how a template's assets were deleted on 2026-08-23.
 *
 * Was `resume_templates` until the portfolio kind arrived; renamed in
 * migration 0044 because a table holding both could not keep that name.
 *
 * Callers never pass `kind` — the accessors in server/profile/ are one per
 * kind and each pins its own, so no call site can forget the filter and show
 * a portfolio theme in the CV template switcher.
 */
export const presentation_templates = pgTable(
	'presentation_templates',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** What this template dresses: 'document' (resume/CV) | 'portfolio'. */
		kind: varchar({ length: 32 }).default('document').notNull(),
		name: varchar({ length: 255 }).notNull(),
		slug: varchar({ length: 255 }).notNull(),
		status: varchar({ length: 255 }).default('published').notNull(),
		sort: integer(),
		config: jsonb(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		/**
		 * A template is addressed by slug from outside this table
		 * (`profile_exports.template`, `applications.cv_template_sent`), and
		 * until now nothing stopped two rows from answering to the same one —
		 * the slug lookup is a `findFirst`, so a duplicate silently picked a
		 * winner. Same defect `profile_versions` had, and the same fix.
		 *
		 * `kind` is in the key so a document template and a portfolio theme
		 * may both be called "acme", which is the point of them being
		 * separate kinds.
		 */
		uniqueIndex('presentation_templates_profile_kind_slug_key').on(
			table.profile_id,
			table.kind,
			table.slug
		),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'presentation_templates_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * A wording a document template uses by default: "the Short summary in the
 * one-page template". One row per (wording, template); at most one wording per
 * field per template, which the write path keeps
 * (setWordingTemplates in server/profile/field-variants.ts).
 *
 * Holds no text. Text per wording per language per template would be a third
 * copy of every field to keep up to date, and the forced value per template
 * this replaces (`profile_template_overrides`) printed the same thing on every
 * document in that template whatever the job. A default fills only what the
 * version leaves alone: a version's own pick, an inherited one, or "the
 * field's own text" chosen on the version, all come first.
 *
 * Both are real foreign keys, so deleting the wording or the template takes
 * the row with it.
 */
export const profile_field_variant_templates = pgTable(
	'profile_field_variant_templates',
	{
		variant_id: integer().notNull(),
		template_id: integer().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table): PgTableExtraConfigValue[] => [
		primaryKey({
			columns: [table.variant_id, table.template_id],
			name: 'profile_field_variant_templates_pkey'
		}),
		index('profile_field_variant_templates_template_idx').on(table.template_id),
		foreignKey({
			columns: [table.variant_id],
			foreignColumns: [profile_field_variants.id],
			name: 'profile_field_variant_templates_variant_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.template_id],
			foreignColumns: [presentation_templates.id],
			name: 'profile_field_variant_templates_template_foreign'
		}).onDelete('cascade')
	]
);

// A template's artwork, as rows rather than uuids inside `config`.
//
// They used to live in the config jsonb (`config.assets.badge`, and a
// top-level `thumbnail`), which meant they were file references no foreign key
// could see. Everything that needed to know about them had to go looking for
// uuid-shaped strings: the reaper matched `config::text ILIKE '%<id>%'`, the
// export walked the parsed object, the import string-replaced the serialised
// one, and the public asset route asked the same ILIKE. Four hand-written
// answers to a question the catalog answers for free.
//
// It also cost real data. The sweep of 2026-08-23 asked "does anything
// reference this file" of `pg_constraint`, which could not see jsonb, and
// deleted a template's six assets; they were restored from a profile
// export archive, which happened to be the only copy.
//
// `key` rather than a column per asset, because the renderer's asset names are
// a template concern and a seventh one should not need a migration. It is the
// same key that used to sit in the jsonb, so the config the renderer receives
// is rebuilt from these rows and nothing downstream changed shape. That
// freedom is what let the portfolio kind arrive here without a migration: its
// slots are simply different strings.
export const presentation_template_assets = pgTable(
	'presentation_template_assets',
	{
		id: serial().primaryKey().notNull(),
		template_id: integer().notNull(),
		/**
		 * Asset slot. Which names are meaningful depends on the template's
		 * `kind`, and nothing here enforces that: a document template reads
		 * badge | screenBackground | printBackground | footer | divider |
		 * thumbnail, a portfolio theme reads logo | hero | ogImage | favicon |
		 * thumbnail.
		 */
		key: varchar({ length: 64 }).notNull(),
		/**
		 * The image, either as a plain file or as a media library rendition,
		 * never both (the check below). CV template artwork stays a file: it
		 * travels with its template, and seeds/ owns the branded template's. A portfolio
		 * theme's images come from the library since 2026-11.
		 */
		file_id: uuid(),
		rendition_id: uuid(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// One file per slot per template — the shape the jsonb object had.
		unique('presentation_template_assets_template_key_unique').on(table.template_id, table.key),
		// "Which templates use this file", asked by the public asset route on
		// every cold fetch and by the orphan reaper for every file it examines.
		index('presentation_template_assets_file_idx').on(table.file_id),
		index('presentation_template_assets_rendition_idx').on(table.rendition_id),
		check(
			'presentation_template_assets_one_source',
			sql`num_nonnulls(${table.file_id}, ${table.rendition_id}) = 1`
		),
		// The row is the slot, so a rendition that goes takes the slot with it,
		// the way a deleted file does.
		foreignKey({
			columns: [table.rendition_id],
			foreignColumns: [media_renditions.id],
			name: 'presentation_template_assets_rendition_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.template_id],
			foreignColumns: [presentation_templates.id],
			name: 'presentation_template_assets_template_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'presentation_template_assets_file_foreign'
		}).onDelete('cascade')
	]
);

export type ProfileTokens = typeof profile_tokens.$inferSelect;

export type ProfileVersions = typeof profile_versions.$inferSelect;

export type ProfileVersionExtensions = typeof profile_version_extensions.$inferSelect;
