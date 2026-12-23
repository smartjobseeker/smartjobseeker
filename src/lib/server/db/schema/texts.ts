/**
 * Cheat sheets and posts, with their versions.
 */
import {
	type AnyPgColumn,
	boolean,
	check,
	foreignKey,
	index,
	integer,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { application_letters, application_questions } from './applications';
import { ai_chats } from './assistant';
import { profiles } from './profile';
import { media_renditions } from './files';
import {
	work_experiences,
	work_experience_projects,
	side_projects,
	project_stories
} from './experience';
import { users } from './accounts';

export const cheat_sheets = pgTable(
	'cheat_sheets',
	{
		id: integer()
			.default(sql`nextval('cheat_sheets_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		title: varchar({ length: 255 }),
		content: text(),
		profile_id: integer().notNull(),
		// Live AI thread pointer for the conversational cheat-sheet editor (see
		// cheat_sheet_versions). Null until the applicant starts an AI thread.
		ai_chat_id: integer(),
		ai_chat_response: text()
	},
	(table) => [
		index('cheat_sheets_ai_chat_id_idx').on(table.ai_chat_id),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'cheat_sheets_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'cheat_sheets_profile_foreign'
		}).onDelete('cascade')
	]
);

export const cheat_sheet_versions = pgTable(
	'cheat_sheet_versions',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		cheat_sheet: integer().notNull(),
		content: text(),
		source: varchar({ length: 255 }).notNull(),
		ai_chat: integer(),
		ai_feedback: text(),
		user_request: text()
	},
	(table) => [
		index('cheat_sheet_versions_ai_chat_idx').on(table.ai_chat),
		index('cheat_sheet_versions_cheat_sheet_idx').on(table.cheat_sheet),
		foreignKey({
			columns: [table.ai_chat],
			foreignColumns: [ai_chats.id],
			name: 'cheat_sheet_versions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.cheat_sheet],
			foreignColumns: [cheat_sheets.id],
			name: 'cheat_sheet_versions_cheat_sheet_foreign'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

/**
 * A blog post on the job seeker's portfolio site (sjs-ops planning/BLOG.md).
 *
 * The public sibling of a STAR story: the applicant's own writing about their
 * work, published as a section of the portfolio for the people who open its
 * link, and retrievable by the writing features as evidence in their words
 * (documents/content-retrieval.ts).
 *
 * `status` is `draft`, `published` or `unpublished`. An admin takedown is
 * `unpublished` with `takedown_reason` set, which the owner sees; publishing
 * again clears it, so a reported post can be fixed and put back.
 *
 * `indexable` is the owner's choice and only that: whether a search engine is
 * told it may index the page is decided at request time from it AND the
 * account's plan (server/posts/indexing.ts), so a plan that lapses takes its
 * posts out of the index without anyone rewriting the column, and paying again
 * puts them back.
 *
 * The four subject links are nullable and SET NULL on delete, the reasoning
 * `project_stories` gives: a post is the applicant's writing and outlives the
 * row it mentions.
 */
export const posts = pgTable(
	'posts',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** The public address, unique per profile. */
		slug: varchar({ length: 255 }).notNull(),
		title: varchar({ length: 255 }).notNull(),
		/** The listing's blurb, the feed's description and the meta description. */
		summary: text(),
		/** Markdown: the version in use. The trail is post_versions. */
		content: text(),
		status: varchar({ length: 20 }).default('draft').notNull(),
		/** Set by an admin taking the post down; the owner is shown it. */
		takedown_reason: text(),
		takedown_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** First publication; orders the listing and dates the feed entry. */
		published_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		/** A media library rendition, like every other image slot. */
		cover_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' }),
		/** Where the post first appeared, when that was somewhere else. */
		canonical_url: text(),
		indexable: boolean().default(false).notNull(),
		/** Pins the post to the portfolio home, like `featured` on roles and projects. */
		featured: boolean().default(false).notNull(),
		/** A language code for the page's `lang`; null is the profile's own. */
		language: varchar({ length: 10 }),
		work_experience_id: integer(),
		work_experience_project_id: integer(),
		side_project_id: integer(),
		story_id: integer(),
		// Live AI thread pointer for the conversational editor, as on stories.
		ai_chat_id: integer(),
		ai_chat_response: text()
	},
	(table) => [
		uniqueIndex('posts_profile_slug_unique').on(table.profile_id, table.slug),
		index('posts_status_idx').on(table.status),
		index('posts_cover_idx').on(table.cover_id),
		index('posts_ai_chat_id_idx').on(table.ai_chat_id),
		index('posts_work_experience_idx').on(table.work_experience_id),
		index('posts_work_experience_project_idx').on(table.work_experience_project_id),
		index('posts_side_project_idx').on(table.side_project_id),
		index('posts_story_idx').on(table.story_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'posts_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'posts_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'posts_work_experience_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'posts_work_experience_project_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'posts_side_project_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.story_id],
			foreignColumns: [project_stories.id],
			name: 'posts_story_foreign'
		}).onDelete('set null')
	]
);

// The post's version trail, the shape story_versions has; see entity-versions.ts.
export const post_versions = pgTable(
	'post_versions',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		post: integer().notNull(),
		content: text(),
		source: varchar({ length: 255 }).notNull(),
		ai_chat: integer(),
		ai_feedback: text(),
		user_request: text()
	},
	(table) => [
		index('post_versions_ai_chat_idx').on(table.ai_chat),
		index('post_versions_post_idx').on(table.post),
		foreignKey({
			columns: [table.ai_chat],
			foreignColumns: [ai_chats.id],
			name: 'post_versions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.post],
			foreignColumns: [posts.id],
			name: 'post_versions_post_foreign'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

/**
 * What the applicant is typing on a text's page and has not saved as a version
 * yet, so a refresh or another browser carries on from it
 * (server/texts/text-drafts.ts).
 *
 * One per text, belonging to exactly one of the five kinds, and gone with it.
 * Not a version: nothing but the text's own page reads it, and it is deleted
 * when it is saved as one. For the same reason the account export leaves it out.
 *
 * `base_version_id` is the version being edited, null for a text written from
 * scratch. It is not a foreign key: a text from before the trail has a first
 * version with no row, and a draft outlives the version it started from.
 *
 * `revision` changes with every write. A page sends the one it last saw, which
 * is how a second window finds out that it would overwrite the first.
 */
export const text_drafts = pgTable(
	'text_drafts',
	{
		id: serial().primaryKey().notNull(),
		letter_id: integer(),
		question_id: integer(),
		story_id: integer(),
		cheat_sheet_id: integer(),
		post_id: integer(),
		content: text().notNull(),
		base_version_id: integer(),
		revision: uuid().defaultRandom().notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		uniqueIndex('text_drafts_letter_unique').on(table.letter_id),
		uniqueIndex('text_drafts_question_unique').on(table.question_id),
		uniqueIndex('text_drafts_story_unique').on(table.story_id),
		uniqueIndex('text_drafts_cheat_sheet_unique').on(table.cheat_sheet_id),
		uniqueIndex('text_drafts_post_unique').on(table.post_id),
		check(
			'text_drafts_one_text',
			sql`num_nonnulls(${table.letter_id}, ${table.question_id}, ${table.story_id}, ${table.cheat_sheet_id}, ${table.post_id}) = 1`
		),
		foreignKey({
			columns: [table.letter_id],
			foreignColumns: [application_letters.id],
			name: 'text_drafts_letter_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.question_id],
			foreignColumns: [application_questions.id],
			name: 'text_drafts_question_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.story_id],
			foreignColumns: [project_stories.id],
			name: 'text_drafts_story_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.cheat_sheet_id],
			foreignColumns: [cheat_sheets.id],
			name: 'text_drafts_cheat_sheet_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.post_id],
			foreignColumns: [posts.id],
			name: 'text_drafts_post_foreign'
		}).onDelete('cascade')
	]
);

/**
 * A visitor's report of a public post, for the admin queue.
 *
 * The notice half of notice and action (the EU Digital Services Act asks a
 * host of user content for a way to report it and a way to act on the
 * report). The reporter's email is optional and only kept to answer them.
 * `resolution` is `unpublished` or `dismissed`, set with `resolved_at`.
 */
export const post_reports = pgTable(
	'post_reports',
	{
		id: serial().primaryKey().notNull(),
		post_id: integer().notNull(),
		reason: text().notNull(),
		reporter_email: varchar({ length: 255 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		resolved_at: timestamp({ withTimezone: true, mode: 'date' }),
		resolved_by: text(),
		resolution: varchar({ length: 20 })
	},
	(table) => [
		index('post_reports_post_idx').on(table.post_id),
		index('post_reports_open_idx').on(table.resolved_at),
		foreignKey({
			columns: [table.post_id],
			foreignColumns: [posts.id],
			name: 'post_reports_post_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.resolved_by],
			foreignColumns: [users.id],
			name: 'post_reports_resolved_by_foreign'
		}).onDelete('set null')
	]
);

/**
 * The pictures a post's body shows, each a rendition in the profile's media
 * library. The body links them as `/assets/<rendition id>`, which serves only
 * a rendition a public reference points at; this row is that reference, and
 * it keeps the rendition from being pruned as unused (sjs-ops planning/BLOG.md).
 */
export const post_images = pgTable(
	'post_images',
	{
		id: serial().primaryKey().notNull(),
		post_id: integer().notNull(),
		rendition_id: uuid().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		uniqueIndex('post_images_post_rendition_unique').on(table.post_id, table.rendition_id),
		index('post_images_rendition_idx').on(table.rendition_id),
		foreignKey({
			columns: [table.post_id],
			foreignColumns: [posts.id],
			name: 'post_images_post_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.rendition_id],
			foreignColumns: [media_renditions.id],
			name: 'post_images_rendition_foreign'
		}).onDelete('cascade')
	]
);

export type CheatSheets = typeof cheat_sheets.$inferSelect;

export type CheatSheetVersions = typeof cheat_sheet_versions.$inferSelect;

export type Posts = typeof posts.$inferSelect;

export type PostVersions = typeof post_versions.$inferSelect;

export type PostReports = typeof post_reports.$inferSelect;

export type TextDrafts = typeof text_drafts.$inferSelect;
