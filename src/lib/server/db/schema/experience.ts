/**
 * Work experience, projects, their technologies and achievements, and the stories told about them.
 */
import {
	type AnyPgColumn,
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	json,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { ai_chats } from './assistant';
import { profiles } from './profile';
import { media_renditions } from './files';

export const project_stories = pgTable(
	'project_stories',
	{
		id: integer()
			.default(sql`nextval('project_stories_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		title: varchar({ length: 255 }),
		situation: text(),
		task: text(),
		action: text(),
		result: text(),
		reflection: text(),
		category: varchar({ length: 255 }),
		profile_id: integer().notNull(),
		// The project this story is about — either kind, or neither.
		//
		// The table is called project_stories and had no way to name a project: a
		// STAR story floated free of the work it described, and the generator
		// reached the project only by *retrieving* it, guessing from the story's
		// title. Linking it makes the subject a fact instead of a guess, and lets
		// the project's own page show the stories written about it.
		//
		// Nullable because most stories are about a role or a situation rather than
		// a project row, and SET NULL rather than CASCADE on delete because a story
		// is the applicant's own writing: deleting the project it mentions must not
		// take the paragraphs with it. Unlike an attached document, which describes
		// something that no longer exists, an unlinked story still reads fine.
		work_experience_project_id: integer(),
		side_project_id: integer(),
		// Or the role it is about, for a story that belongs to the job rather than
		// one project in it: bringing a junior developer up to speed, changing how
		// the team planned its work. Without it those stories could only float
		// free. One link at most across the three; the link endpoint clears the
		// others. SET NULL for the same reason as the two above.
		work_experience_id: integer(),
		// Live AI thread pointer for the conversational story editor (see
		// story_versions). Null until the applicant starts an AI thread on the story.
		ai_chat_id: integer(),
		ai_chat_response: text()
	},
	(table) => [
		index('project_stories_ai_chat_id_idx').on(table.ai_chat_id),
		index('project_stories_work_experience_project_idx').on(table.work_experience_project_id),
		index('project_stories_side_project_idx').on(table.side_project_id),
		index('project_stories_work_experience_idx').on(table.work_experience_id),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'project_stories_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'project_stories_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'project_stories_work_experience_project_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'project_stories_side_project_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'project_stories_work_experience_foreign'
		}).onDelete('set null')
	]
);

export const side_project_technologies = pgTable(
	'side_project_technologies',
	{
		id: serial().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		side_project_id: integer().notNull(),
		tags: json()
	},
	(table) => [
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'side_project_technologies_side_project_foreign'
		}).onDelete('cascade')
	]
);

export const work_experience_achievements = pgTable(
	'work_experience_achievements',
	{
		id: integer()
			.default(sql`nextval('work_experience_achievements_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		description: varchar({ length: 255 }),
		work_experience_id: integer().notNull(),
		fa_icon: varchar({ length: 255 }),
		tags: json()
	},
	(table) => [
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'work_experience_achievements_work_experience_foreign'
		}).onDelete('cascade')
	]
);

export const work_experience_projects = pgTable(
	'work_experience_projects',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		work_experience_id: integer(),
		name: varchar({ length: 255 }),
		// The applicant's own part in the project ("tech lead", "sole developer"),
		// for the projects where that is not what the role's position already
		// says. Empty is the usual case and prints nothing. Not called `role`: in
		// this codebase a role IS a work experience, and the assistant reads this
		// row's `work_experience` field as "the role it was part of".
		project_role: varchar({ length: 255 }),
		url: varchar({ length: 255 }),
		// Mirrors side_projects.repo_url. Often empty here — most work code is
		// private — but a role project with a public repo can be read the same way
		// a side project is, and without this it could only ever be given a corpus
		// by hand. There is no `stars` twin: a starred repo is a side-project
		// vanity metric, and a role project's CV entry is about the work.
		repo_url: varchar({ length: 255 }),
		start_date: date(),
		end_date: date(),
		// The short version, a few lines, which is what a CV or resume prints.
		// The description and outcome are the whole story, for the complete
		// profile and the site (planning/PROJECT-SUMMARIES.md).
		summary: text(),
		description: text(),
		// What came of it, as prose. Migrations 0135 and 0136 made it a list of
		// achievements for a day; 0137 brought it back, because the applicant
		// writes a project's result as one text (planning/ROLE-PROJECT-PARITY.md).
		outcome: text(),
		// Where the project is shown: the Resume, CV and Site switches and a
		// version's tags, as on a side project. The documents print a role's
		// projects since 2026-12, and every project from before was written off
		// them (`!resume` + `!cv`) so that no document changed.
		tags: json(),
		// Shown in full under the site's Selected work, the applicant's pick of
		// their best. A column rather than a tag: a tag that is not a base
		// template is read as a version slug, which would take the project off
		// every version not called "featured". See site-lists.ts.
		featured: boolean().default(false).notNull(),
		// Its place in Selected work when the applicant has ordered it by hand,
		// shared with featured roles and side projects. Null everywhere is
		// career order; see site-lists.ts.
		featured_sort: integer(),
		// The featured card's own two lines, written for the site: what the
		// work is in one sentence, and what came of it. Empty, the card takes
		// the first sentence of the description and of the outcome.
		// Shared with featured roles and side projects; see work-slides.ts.
		featured_summary: text(),
		featured_result: text(),
		/**
		 * Its logo, as a side project has one (a media library rendition). The
		 * site's slide takes the project's logo over its employer's. Its
		 * screenshots are `project_images`.
		 */
		logo_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' })
	},
	(table) => [
		index('work_experience_projects_logo_idx').on(table.logo_id),
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'work_experience_projects_work_experience_foreign'
		}).onDelete('cascade')
	]
);

export const work_experience_technologies = pgTable(
	'work_experience_technologies',
	{
		id: integer()
			.default(sql`nextval('work_experience_technologies_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		work_experience_id: integer().notNull(),
		tags: json()
	},
	(table) => [
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'work_experience_technologies_work_experience_foreign'
		}).onDelete('cascade')
	]
);

export const side_projects = pgTable(
	'side_projects',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		// The applicant's part in it when the project is not simply theirs:
		// "contributor" to someone else's open-source project, "co-founder".
		// Empty means they made it. Named as on work_experience_projects.
		project_role: varchar({ length: 255 }),
		start_date: date(),
		end_date: date(),
		profile_id: integer().notNull(),
		url: varchar({ length: 255 }),
		repo_url: varchar({ length: 255 }),
		stars: integer(),
		// What a CV or resume prints. The description and outcome are the whole
		// story, as on a role's project, for the complete profile and the site.
		summary: text(),
		description: text(),
		outcome: text(),
		tags: json(),
		/** Shown in full under the site's Selected work; see work_experience_projects.featured. */
		featured: boolean().default(false).notNull(),
		/** Its place in Selected work; see work_experience_projects.featured_sort. */
		featured_sort: integer(),
		/** The featured card's two lines; see work_experience_projects.featured_summary. */
		featured_summary: text(),
		featured_result: text(),
		/**
		 * The project's mark, where a role has its employer's: the site's Selected
		 * work prints it on the project's slide (a media library rendition). Its
		 * screenshots are `project_images`.
		 */
		logo_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' })
	},
	(table) => [
		index('side_projects_logo_idx').on(table.logo_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'side_projects_profile_foreign'
		}).onDelete('cascade')
	]
);

export const work_experience_project_technologies = pgTable(
	'work_experience_project_technologies',
	{
		id: serial().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		work_experience_project_id: integer(),
		name: varchar({ length: 255 }),
		tags: json()
	},
	(table) => [
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'work_experience_project_technologies_work___27d59b1f_foreign'
		}).onDelete('cascade')
	]
);

export const side_project_achievements = pgTable(
	'side_project_achievements',
	{
		id: integer()
			.default(sql`nextval('side_project_achievements_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		description: varchar({ length: 255 }),
		side_project_id: integer().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		sort: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'side_project_achievements_side_project_foreign'
		}).onDelete('cascade')
	]
);

export const work_experiences = pgTable(
	'work_experiences',
	{
		name: text().notNull(),
		// Where the employer is. How the work was done is `work_mode`.
		location: text().notNull(),
		// onsite | hybrid | remote, the job side's `work_location` words; null
		// when the applicant has not said, which prints as a role did before the
		// column (migration 0083). See $lib/work-mode.ts.
		work_mode: varchar({ length: 16 }),
		description: text().notNull(),
		position: text().notNull(),
		// Short one-line lead shown above the achievements on a resume (used by the
		// structured templates). Distinct from `summary`, the longer role blurb.
		headline: varchar({ length: 255 }),
		summary: text().notNull(),
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		profile_id: integer().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		start_date: date(),
		end_date: date(),
		website: varchar({ length: 255 }),
		tags: json(),
		/**
		 * Shown under the site's Selected work, beside the featured projects:
		 * for work that is the role itself rather than a project in it. Unlike a
		 * featured project it also stays in the career, which would otherwise
		 * have a gap. See work_experience_projects.featured and site-lists.ts.
		 */
		featured: boolean().default(false).notNull(),
		/** Its place in Selected work; see work_experience_projects.featured_sort. */
		featured_sort: integer(),
		/** The featured card's two lines; see work_experience_projects.featured_summary. */
		featured_summary: text(),
		featured_result: text(),
		/** Media library renditions (see `media_renditions`). */
		logo_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' }),
		banner_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' })
	},
	(table) => [
		index('work_experiences_logo_idx').on(table.logo_id),
		index('work_experiences_banner_idx').on(table.banner_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'work_experiences_profile_foreign'
		}).onDelete('cascade')
	]
);

// Append-only version trail for the conversational project-story editor.
// Mirrors question_versions (identical shape, `story` FK instead of `question`);
// see entity-versions.ts for the shared record/build/trim engine. `content`
// holds one canonical STAR markdown document per version (see $lib/interview/star).
export const story_versions = pgTable(
	'story_versions',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		story: integer().notNull(),
		content: text(),
		source: varchar({ length: 255 }).notNull(),
		ai_chat: integer(),
		ai_feedback: text(),
		user_request: text()
	},
	(table) => [
		index('story_versions_ai_chat_idx').on(table.ai_chat),
		index('story_versions_story_idx').on(table.story),
		foreignKey({
			columns: [table.ai_chat],
			foreignColumns: [ai_chats.id],
			name: 'story_versions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.story],
			foreignColumns: [project_stories.id],
			name: 'story_versions_story_foreign'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

/**
 * A project's screenshots, in order; the first is its cover
 * (sjs-ops planning/PROJECT-GALLERY.md). A row is a public reference to its
 * rendition, as a post's `post_images` are: `/assets/<id>` serves it while
 * the row exists. It belongs to a side project or a role's project, exactly
 * one, as `project_stories` links to either.
 */
export const project_images = pgTable(
	'project_images',
	{
		id: serial().primaryKey().notNull(),
		side_project_id: integer(),
		work_experience_project_id: integer(),
		rendition_id: uuid().notNull(),
		sort: integer().default(0).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		uniqueIndex('project_images_side_project_rendition_unique').on(
			table.side_project_id,
			table.rendition_id
		),
		uniqueIndex('project_images_work_experience_project_rendition_unique').on(
			table.work_experience_project_id,
			table.rendition_id
		),
		index('project_images_rendition_idx').on(table.rendition_id),
		check(
			'project_images_one_project',
			sql`num_nonnulls(${table.side_project_id}, ${table.work_experience_project_id}) = 1`
		),
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'project_images_side_project_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'project_images_work_experience_project_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.rendition_id],
			foreignColumns: [media_renditions.id],
			name: 'project_images_rendition_foreign'
		}).onDelete('cascade')
	]
);

export type ProjectStories = typeof project_stories.$inferSelect;

export type SideProjectTechnologies = typeof side_project_technologies.$inferSelect;

export type WorkExperienceAchievements = typeof work_experience_achievements.$inferSelect;

export type WorkExperienceProjects = typeof work_experience_projects.$inferSelect;

export type WorkExperienceTechnologies = typeof work_experience_technologies.$inferSelect;

export type SideProjects = typeof side_projects.$inferSelect;

export type WorkExperienceProjectTechnologies =
	typeof work_experience_project_technologies.$inferSelect;

export type SideProjectAchievements = typeof side_project_achievements.$inferSelect;

export type WorkExperiences = typeof work_experiences.$inferSelect;

export type StoryVersions = typeof story_versions.$inferSelect;
