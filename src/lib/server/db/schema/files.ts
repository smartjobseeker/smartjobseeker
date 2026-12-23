/**
 * Stored files, the media library, and the documents a profile was given.
 */
import {
	type AnyPgColumn,
	bigint,
	boolean,
	date,
	foreignKey,
	index,
	integer,
	json,
	jsonb,
	pgTable,
	serial,
	smallint,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { SafeZone } from '../../../media-library';
import { users } from './accounts';
import { presentation_templates } from './versions';
import { profiles } from './profile';
import { work_experiences, work_experience_projects, side_projects } from './experience';

/**
 * One GitHub App installation a user has granted us.
 *
 * The row holds an installation *id*, not a credential: on its own it opens
 * nothing. Access tokens are minted on demand from the app private key, live an
 * hour, and are never stored. Revocation happens on GitHub's side — the user
 * uninstalls the app and the id simply stops working, so there is nothing here
 * that has to be cleaned up for access to end.
 *
 * One row per (user, installation) because a person can install on their
 * personal account and on an org separately, and a repo is reachable through
 * whichever installation covers it.
 */
export const github_app_installations = pgTable(
	'github_app_installations',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		/** GitHub's installation id. Not secret. */
		installation_id: integer().notNull(),
		/** The account the app was installed on — a user or an org login. */
		account_login: varchar({ length: 255 }),
		account_type: varchar({ length: 32 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'github_app_installations_user_fkey'
		}).onDelete('cascade'),
		// Re-installing, or completing the callback twice, must update rather than
		// duplicate — the pair is the identity.
		uniqueIndex('github_app_installations_user_installation_unique').on(
			table.user_id,
			table.installation_id
		)
	]
);

export const files = pgTable('files', {
	id: uuid().primaryKey().notNull(),
	storage: varchar({ length: 255 }).notNull(),
	filename_disk: varchar({ length: 255 }),
	filename_download: varchar({ length: 255 }).notNull(),
	title: varchar({ length: 255 }),
	type: varchar({ length: 255 }),
	charset: varchar({ length: 50 }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	filesize: bigint({ mode: 'number' }),
	width: integer(),
	height: integer(),
	duration: integer(),
	embed: varchar({ length: 200 }),
	description: text(),
	location: text(),
	tags: text(),
	metadata: json(),
	focal_point_x: integer(),
	focal_point_y: integer(),
	tus_id: varchar({ length: 64 }),
	tus_data: json(),
	uploaded_on: timestamp({ withTimezone: true, mode: 'date' }),
	created_on: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
		.default(sql`CURRENT_TIMESTAMP`)
		.notNull(),
	modified_on: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
		.default(sql`CURRENT_TIMESTAMP`)
		.notNull()
});

// --- Media library (see planning/MEDIA-LIBRARY.md) ---
//
// Every image a profile shows or hands to a platform, kept once as the
// original it was uploaded as and cut into a rendition for each place it goes.
// Until 2026-11 each image slot kept its own copy instead, fitted inside 800px
// and re-encoded on upload, so no slot kept an original, one picture in two
// slots was two unrelated files, and nothing knew what size a site wanted.

/**
 * One uploaded image, as it was uploaded.
 *
 * The original (`file_id`) is private for good: nothing serves it publicly and
 * nothing re-encodes it. Its metadata is cut out on the way in without
 * touching the pixels (`server/media/strip-metadata.ts`). The orientation the
 * camera wrote goes with the rest, so it is kept here and applied whenever a
 * rendition is drawn.
 *
 * An item never changes once written. A new version of a picture is a new
 * item whose `replaces_id` names the one it supersedes, and that link is what
 * lets the media page list the platforms still showing the old one.
 */
export const media_items = pgTable(
	'media_items',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** photo | banner | logo | icon | other (`MEDIA_KINDS`). */
		kind: varchar({ length: 16 }).default('other').notNull(),
		label: varchar({ length: 255 }),
		/** The original: the upload's own bytes, less their metadata. */
		file_id: uuid().notNull(),
		/** Pixel size as the picture is seen, with `orientation` applied. */
		width: integer().notNull(),
		height: integer().notNull(),
		/** What `file_id` holds, read from its bytes: jpeg | png | webp | gif | svg. */
		format: varchar({ length: 8 }).notNull(),
		has_alpha: boolean().default(false).notNull(),
		/** The EXIF orientation (1-8) the upload carried. 1 is upright as stored. */
		orientation: smallint().default(1).notNull(),
		replaces_id: integer().references((): AnyPgColumn => media_items.id, {
			onDelete: 'set null'
		}),
		/** The banner template this was rendered from; null for an upload. */
		template_id: integer().references((): AnyPgColumn => presentation_templates.id, {
			onDelete: 'set null'
		}),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('media_items_profile_idx').on(table.profile_id),
		index('media_items_file_idx').on(table.file_id),
		index('media_items_replaces_idx').on(table.replaces_id),
		index('media_items_template_idx').on(table.template_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'media_items_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'media_items_file_foreign'
		}).onDelete('cascade')
	]
);

/**
 * What a platform asks for in one image slot: a pixel size, the formats it
 * takes, the largest file it accepts, the shape it crops to and what it
 * covers.
 *
 * Platforms change these, so they are rows rather than code. The shared ones
 * (`profile_id` null) are seeded by migration and named by `key`, which is
 * also how an export refers to them, since their ids differ per database. A
 * profile can add its own for a site that wants something odd.
 *
 * `source_url` and `verified_on` say which page the numbers came from and when
 * someone last read it. A preset without them is a guess, and the page says
 * so.
 */
export const media_presets = pgTable(
	'media_presets',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer(),
		/** Stable name of a shared preset ('linkedin-background'); null on a profile's own. */
		key: varchar({ length: 64 }),
		platform: varchar({ length: 100 }).notNull(),
		slot: varchar({ length: 100 }).notNull(),
		/** The kind of item it suits, which is where the page offers it first. */
		kind: varchar({ length: 16 }).default('other').notNull(),
		width: integer().notNull(),
		height: integer().notNull(),
		/** Accepted output formats, preferred first (`OUTPUT_FORMATS`). */
		formats: jsonb().$type<string[]>().default(['jpeg', 'png']).notNull(),
		max_bytes: integer(),
		/** none | circle | rounded: the shape the platform shows it in. */
		mask: varchar({ length: 16 }).default('none').notNull(),
		/** Rectangles in preset pixels (`SafeZone`). */
		safe_zone: jsonb().$type<SafeZone[]>(),
		note: text(),
		source_url: varchar({ length: 500 }),
		verified_on: date(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('media_presets_shared_key')
			.on(table.key)
			.where(sql`profile_id IS NULL`),
		index('media_presets_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'media_presets_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * An item cut to one shape: a crop of the original, at one pixel size, in one
 * format. Slots point at these, so a profile photo is a rendition and never
 * the original.
 *
 * A rendition is named by what it is made of, which is why the unique key is
 * every input: it never changes, and a new crop is a new rendition. That is
 * what lets `/assets/<id>` tell a cache to keep it for a year, and what lets an
 * application record exactly which picture went up on a platform. The bytes
 * are a cache (`file_id`, null until first drawn) and can always be rebuilt
 * from the original; the row is kept while anything points at it.
 *
 * The id is a uuid because it is a public URL. A serial would let anyone walk
 * every profile photo in the database by counting.
 */
export const media_renditions = pgTable(
	'media_renditions',
	{
		id: uuid().defaultRandom().primaryKey().notNull(),
		item_id: integer().notNull(),
		/** The preset it was cut for; null for a free crop, which is what slots use. */
		preset_id: integer(),
		/** The crop, in pixels of the upright original. */
		crop_x: integer().notNull(),
		crop_y: integer().notNull(),
		crop_w: integer().notNull(),
		crop_h: integer().notNull(),
		/** The size it is drawn at. */
		width: integer().notNull(),
		height: integer().notNull(),
		/** jpeg | png | webp (`OUTPUT_FORMATS`). */
		format: varchar({ length: 8 }).notNull(),
		/** The encoder quality the render settled on to fit the preset's size limit. */
		quality: smallint(),
		file_id: uuid(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// Leads with item_id, so it is also the index for "every rendition of an item".
		unique('media_renditions_identity_key')
			.on(
				table.item_id,
				table.preset_id,
				table.crop_x,
				table.crop_y,
				table.crop_w,
				table.crop_h,
				table.width,
				table.height,
				table.format
			)
			.nullsNotDistinct(),
		index('media_renditions_preset_idx').on(table.preset_id),
		index('media_renditions_file_idx').on(table.file_id),
		foreignKey({
			columns: [table.item_id],
			foreignColumns: [media_items.id],
			name: 'media_renditions_item_foreign'
		}).onDelete('cascade'),
		// No action rather than restrict: deleting a profile removes its presets
		// and its renditions in one statement, and no action is checked at the end
		// of it. Deleting a preset something was cut for is refused.
		foreignKey({
			columns: [table.preset_id],
			foreignColumns: [media_presets.id],
			name: 'media_renditions_preset_foreign'
		}),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'media_renditions_file_foreign'
		}).onDelete('set null')
	]
);

// --- Document ingestion (see planning/DOCUMENT-INGESTION.md) ---
// A user uploads files / a ZIP to their profile; we extract text and summarize
// it for AI features. The ingestion UNIT is a "project" (one upload / archive),
// grouping its extracted source files. The raw archive is NOT retained — only
// extracted text — so junk (node_modules, binaries) never sits at rest.
export const profile_document_projects = pgTable(
	'profile_document_projects',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		// The project this upload belongs to — either a work-experience project or a
		// side (personal) project. Nullable so a legacy/unattached row can exist, but
		// the UI always attaches to one.
		work_experience_id: integer(),
		work_experience_project_id: integer(),
		side_project_id: integer(),
		// Original blob for a loose single-file upload (e.g. a PDF); null for
		// archives, whose raw bytes are discarded after extraction.
		file_id: uuid(),
		kind: varchar({ length: 16 }).default('file').notNull(), // "file" | "archive" | "github_repo" | ...
		title: varchar({ length: 255 }),
		original_filename: varchar({ length: 512 }),
		// Provider-agnostic provenance for the attachment. Uploads:
		// { type: "upload" | "archive", filename }. Future git sources:
		// { type: "github_repo", owner, repo, ref, sha, visibility, url }. Generalizes
		// original_filename so new source types need no new columns.
		source: jsonb(),
		// LLM project-level "reference notes" — the retrievable unit for job-aware
		// prompts (NOT merged into collected_data; see DOCUMENT-INGESTION.md § AI).
		summary: text(),
		// Key technologies/keywords the summarizer extracted, for deterministic
		// project↔job relevance ranking.
		keywords: json(),
		status: varchar({ length: 32 }).default('pending').notNull(),
		// pending | extracting | extracted | partial | failed
		extraction_error: text(),
		// Manifest of skipped archive entries [{ path, reason }] for user visibility.
		skipped: json(),
		file_count: integer().default(0).notNull(),
		total_chars: integer().default(0).notNull(),
		total_bytes: integer().default(0).notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('profile_document_projects_file_idx').on(table.file_id),
		index('profile_document_projects_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_document_projects_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'profile_document_projects_work_experience_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'profile_document_projects_work_experience_project_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'profile_document_projects_side_project_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'profile_document_projects_file_foreign'
		}).onDelete('set null')
	]
);

export const profile_document_files = pgTable(
	'profile_document_files',
	{
		id: serial().primaryKey().notNull(),
		project_id: integer().notNull(),
		// Sanitized, archive-relative path (e.g. "src/lib/foo.ts").
		path: varchar({ length: 1024 }),
		ext: varchar({ length: 32 }),
		extracted_text: text(),
		chars: integer().default(0).notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('profile_document_files_project_idx').on(table.project_id),
		foreignKey({
			columns: [table.project_id],
			foreignColumns: [profile_document_projects.id],
			name: 'profile_document_files_project_foreign'
		}).onDelete('cascade')
	]
);

// Cached embeddings for the applicant's OWN projects — the corpus for semantic
// RAG retrieval (which of a user's projects fit a given job, cited in cover
// letters / application answers, and fed to match scoring).
//
// One row per EMBEDDABLE UNIT, not per project, so a project with several
// attachments (multiple uploads and/or git repos) keeps a distinct vector for
// each source instead of averaging them into one blurry project vector:
//   - source_type "project_typed" (attachment_id 0): the project's own typed
//     data (name/description/technologies/achievements).
//   - source_type "attachment" (attachment_id = profile_document_projects.id):
//     one uploaded doc/archive/repo.
// Retrieval max-pools a project's units → project relevance = its best-matching
// source, so adding a repo can only help a project surface, never wash it out.
//
// Polymorphic over side_projects and work_experience_projects (project_kind +
// project_id), so no single FK to a project; profile_id scopes queries and
// cascades on profile delete. An attachment/project delete leaves a harmless
// orphan row that retrieval never reads (it only scores units for currently
// loaded projects). `content_hash` gates re-embedding: a stored vector is reused
// only while that unit's composed text is byte-identical, so any typed edit,
// re-summarized doc, or new commit invalidates it on the next retrieval. Vector
// stored native as jsonb and truncated to the working dim on load; the corpus is
// bounded per profile, so JS cosine — no pgvector. `model` invalidates rows when
// the embedding model changes (vectors across models are incomparable).
export const project_embeddings = pgTable(
	'project_embeddings',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		source_type: varchar({ length: 16 }).notNull(), // project_typed | attachment
		project_kind: varchar({ length: 32 }).notNull(), // side_project | work_experience_project
		project_id: integer().notNull(),
		// profile_document_projects.id for an attachment unit; 0 for project_typed.
		attachment_id: integer().default(0).notNull(),
		content_hash: varchar({ length: 64 }).notNull(),
		embedding: jsonb().notNull(),
		model: varchar({ length: 100 }).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull()
	},
	(table) => [
		// Upsert target: one cached vector per unit. attachment_id 0 keeps the typed
		// unit unique per project without a partial index (NULLs would not collide).
		uniqueIndex('project_embeddings_unit_key').on(
			table.project_kind,
			table.project_id,
			table.attachment_id
		),
		index('project_embeddings_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'project_embeddings_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Generic per-profile embedding cache for ANY content unit — the unit-type-
 * agnostic sibling of project_embeddings (Feature 5 / scale foundation). One
 * native vector per (unit_type, unit_id, sub_id) so STAR stories, cheat sheets,
 * application texts, etc. are all semantically retrievable by the unified
 * generation-context provider through the same embed/cosine/truncate/hash-cache
 * machinery. sub_id 0 is the unit itself; a positive value is a sub-unit (e.g.
 * an attachment), mirroring project_embeddings.attachment_id. Bounded per
 * profile → jsonb + JS cosine, no pgvector. Hash-gated lazy re-embed. See
 * documents/content-embeddings.ts and planning/SEMANTIC-MATCHING-AND-RAG.md.
 */
export const content_embeddings = pgTable(
	'content_embeddings',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		unit_type: varchar({ length: 32 }).notNull(),
		unit_id: integer().notNull(),
		sub_id: integer().default(0).notNull(),
		content_hash: varchar({ length: 64 }).notNull(),
		embedding: jsonb().notNull(),
		model: varchar({ length: 100 }).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull()
	},
	(table) => [
		// Upsert target: one cached vector per unit. sub_id 0 keeps the unit itself
		// unique per type without a partial index (NULLs would not collide). unit_type
		// is part of the key because ids only disambiguate within a type.
		uniqueIndex('content_embeddings_unit_key').on(table.unit_type, table.unit_id, table.sub_id),
		index('content_embeddings_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'content_embeddings_profile_foreign'
		}).onDelete('cascade')
	]
);

export type ContentEmbeddings = typeof content_embeddings.$inferSelect;

export type ProfileDocumentProjects = typeof profile_document_projects.$inferSelect;

export type ProfileDocumentFiles = typeof profile_document_files.$inferSelect;

export type Files = typeof files.$inferSelect;
