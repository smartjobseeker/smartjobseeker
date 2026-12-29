/**
 * A profile and the entries on it that are not work or projects.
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
	jsonb,
	pgTable,
	serial,
	smallint,
	text,
	timestamp,
	unique,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { Place } from '../../../data/places';
import type { OtherProfile } from '../../../other-profiles';
import { media_renditions, files } from './files';
import { presentation_templates, profile_versions } from './versions';
import { users } from './accounts';
import { work_experiences, work_experience_projects, side_projects } from './experience';

export const collected_data = pgTable(
	'collected_data',
	{
		id: serial().primaryKey().notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		schema: text(),
		data: text(),
		profile_id: integer()
	},
	(table) => [
		index('collected_data_profile_updated_idx').on(table.profile_id, table.date_updated.desc()),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'collected_data_profile_foreign'
		}).onDelete('cascade')
	]
);

export const education = pgTable(
	'education',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		institution: varchar({ length: 255 }),
		location: varchar({ length: 255 }),
		url: varchar({ length: 255 }),
		area: varchar({ length: 255 }),
		study_type: varchar({ length: 255 }),
		graduation_year: integer(),
		start_date: date(),
		end_date: date(),
		profile_id: integer().notNull(),
		summary: text(),
		tags: json(),
		/**
		 * The qualification's level on the European Qualifications Framework (1-8:
		 * a secondary diploma 4, a bachelor's 6, a master's 7), as the applicant
		 * set it. Null means read it from `study_type` (`eqfOfStudyType`,
		 * lib/job-requirements.ts), so a stored level is always the applicant's
		 * own and never goes stale when the text changes. Held against what a
		 * posting asks for (planning/JOB-REQUIREMENTS.md in the ops repo).
		 */
		level: smallint(),
		/** Media library renditions (see `media_renditions`). */
		logo_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' }),
		banner_id: uuid().references((): AnyPgColumn => media_renditions.id, { onDelete: 'set null' })
	},
	(table) => [
		index('education_logo_idx').on(table.logo_id),
		index('education_banner_idx').on(table.banner_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'education_profile_foreign'
		}).onDelete('cascade')
	]
);

export const highlights = pgTable(
	'highlights',
	{
		id: integer()
			.default(sql`nextval('highlights_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		text: varchar({ length: 255 }),
		fa_icon: varchar({ length: 255 }),
		type: varchar({ length: 50 }).default('highlight'),
		icon_name: varchar({ length: 50 })
	},
	(table) => [
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'highlights_profile_foreign'
		}).onDelete('cascade')
	]
);

export const languages = pgTable(
	'languages',
	{
		id: integer()
			.default(sql`nextval('languages_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		language_code: varchar({ length: 255 }),
		proficiency: varchar({ length: 255 }),
		profile_id: integer().notNull(),
		sort: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'languages_profile_foreign'
		}).onDelete('cascade')
	]
);

export const profile_exports = pgTable(
	'profile_exports',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('published').notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		file_id: uuid().notNull(),
		file_type: varchar({ length: 255 }).notNull(),
		export_type: varchar({ length: 255 }).notNull(),
		export_format: varchar({ length: 255 }),
		// Presentation template slug the export was rendered with (a presentation_templates
		// slug); null means the default ProfileDisplay template.
		template: varchar({ length: 50 }),
		// Language the export was rendered in (a locale code); null means the base
		// English export. Keeps per-language PDFs distinct at retrieval time.
		locale: varchar({ length: 16 }),
		description: text(),
		source_url: varchar({ length: 512 })
	},
	(table) => [
		index('profile_exports_file_idx').on(table.file_id),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'profile_exports_file_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_exports_profile_foreign'
		}).onDelete('cascade')
	]
);

export const references = pgTable(
	'references',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		author: varchar({ length: 255 }).notNull(),
		author_position: varchar({ length: 255 }),
		// How a recruiter reaches the referee. Optional, and stored on the row
		// rather than only in the quote, because "send us two references" asks
		// for people who can be contacted — a testimonial without a way to reach
		// its author does not answer it. Deliberately NOT rendered on a public
		// CV: see ProfileDisplay, which shows the quote and "references on
		// request", so someone else's phone number is not published by a share
		// link. Not loaded into the tree those pages serialise either
		// (PROFILE_INCLUDE in server/profile/default.ts).
		author_email: varchar({ length: 255 }),
		author_phone: varchar({ length: 50 }),
		text: text(),
		profile_id: integer().notNull()
	},
	(table) => [
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'references_profile_foreign'
		}).onDelete('cascade')
	]
);

export const import_logs = pgTable(
	'import_logs',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		user_id: varchar({ length: 255 }).notNull(),
		user_email: varchar({ length: 255 }),
		profile_id: integer(),
		event: varchar({ length: 50 }).notNull(),
		file_name: varchar({ length: 255 }),
		file_format: varchar({ length: 50 }),
		doc_type: varchar({ length: 20 }),
		sections: json(),
		changes: json(),
		error: text(),
		parsed_data: json(),
		file_id: varchar({ length: 255 })
	},
	(table) => [
		index('import_logs_date_created_idx').using('btree', table.date_created.asc().nullsLast()),
		index('import_logs_user_id_idx').using('btree', table.user_id.asc().nullsLast())
	]
);

export const profiles = pgTable(
	'profiles',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		// When something a resume or CV prints last changed. Narrower than
		// date_updated, which posts, letters, stories and cheat sheets bump too:
		// the Resumes & CVs page compares a stored PDF against this to say it is
		// out of date. Null until the first such change after it was added.
		printed_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		title: varchar({ length: 255 }),
		phone_number: varchar({ length: 255 }),
		email_address: varchar({ length: 255 }),
		personal_website: varchar({ length: 255 }),
		subtitle: varchar({ length: 255 }),
		core_stack: varchar({ length: 255 }),
		linkedin_profile: varchar({ length: 255 }),
		github_profile: varchar({ length: 255 }),
		headline: varchar({ length: 255 }),
		summary: text(),
		nationality: varchar({ length: 255 }),
		location_url: varchar({ length: 255 }),
		location_timezone: varchar({ length: 255 }),
		sort: integer(),
		country_code: varchar({ length: 10 }),
		is_default: boolean().default(false),
		slug: varchar({ length: 255 }),
		// Profiles on any other site, in the applicant's order and under the names
		// they gave them (lib/other-profiles.ts).
		other_profiles: jsonb().$type<OtherProfile[]>(),
		company_name: varchar({ length: 255 }),
		street_address: varchar({ length: 255 }),
		postal_code: varchar({ length: 20 }),
		// The business address's town, beside the street and postal code above.
		// Not where the applicant is for a job search: that is `location`, which
		// can say "Amsterdam area" or "Remote" where an address cannot.
		city: varchar({ length: 255 }),
		vat_id: varchar({ length: 50 }),
		kvk_number: varchar({ length: 50 }),
		// What the applicant's own business does, as registered (a KvK
		// "activiteitenomschrijving"). Private like the rest of the block.
		business_activities: text(),
		about_me_text: text(),
		// What they want next, written for employers: a job site's "what are you
		// looking for" box. Private on the portfolio site and out of the AI
		// snapshot (see page-profile.ts and export.ts).
		looking_for_text: text(),
		meta_image_url: varchar({ length: 500 }),
		dev_start_year: integer(),
		python_js_start_year: integer(),
		remote_start_year: integer(),
		signal_profile: varchar({ length: 500 }),
		whatsapp_number: varchar({ length: 50 }),
		telegram_username: varchar({ length: 100 }),
		user_id: text(),
		public_cv_version_id: integer(),
		public_resume_version_id: integer(),
		/**
		 * The version a tailored resume or CV starts from, and the one an
		 * application's resume card picks when nothing is recorded. It used to
		 * be the public version, so a profile that wanted a default had to
		 * publish it; the migration that added these copied the public pair.
		 * Null means the profile itself, unfiltered.
		 */
		base_cv_version_id: integer(),
		base_resume_version_id: integer(),
		/**
		 * The portfolio site's two pointers, the same shape as the pair above:
		 * which profile version feeds it, and which theme dresses it. Both null
		 * means the site is not published — there is no separate on/off flag,
		 * because "published" is exactly "something to show and something to
		 * show it with".
		 *
		 * A theme rather than a template *slug* (which is how a document names
		 * its template) because a slug only identifies a row together with a
		 * kind, and a pointer that could silently resolve to a CV template is
		 * worse than one the database refuses. The FK also survives a rename,
		 * which slug-as-reference has cost here twice.
		 */
		public_portfolio_version_id: integer(),
		/**
		 * Declared inline with an `AnyPgColumn` return type rather than in the
		 * `foreignKey()` block below, and that annotation is load-bearing.
		 * `presentation_templates` already points at `profiles`, so this edge
		 * closes a type cycle; without the annotation TypeScript gives up on
		 * BOTH tables ("implicitly has type 'any' ... referenced in its own
		 * initializer") and every query against either degrades. Measured: 554
		 * errors against a baseline of 31, almost none of them in files this
		 * touched. It is the documented way out of a circular reference.
		 */
		public_portfolio_theme_id: integer().references((): AnyPgColumn => presentation_templates.id, {
			onDelete: 'set null'
		}),
		source_cv: uuid(),
		location: varchar({ length: 255 }),
		/**
		 * Where the applicant lives, as picked from the gazetteer: what the
		 * picks and the matcher read. `location` above stays the printed text,
		 * filled from `place.label` on a pick unless the user wrote their own.
		 */
		place: jsonb().$type<Place>(),
		/**
		 * The profile photo, a rendition in the media library. Typed through
		 * `AnyPgColumn` for the reason `public_portfolio_theme_id` gives:
		 * `media_items` points back at `profiles`, so this edge closes a cycle.
		 */
		profile_photo_id: uuid().references((): AnyPgColumn => media_renditions.id, {
			onDelete: 'set null'
		}),
		browser_user_agent: varchar({ length: 500 }),
		browser_language: varchar({ length: 50 }),
		browser_timezone: varchar({ length: 100 }),
		ui_preferences: jsonb().default({}),
		/**
		 * What they ask to be paid, one ask per kind of work: a salary per month
		 * or year with what the job pays besides (`EmployedSettings`), and a rate
		 * per hour, day or month with what freelancing costs (`FreelanceSettings`),
		 * both in lib/salary/settings.ts. Null for a kind they have not set up.
		 *
		 * They replaced one hourly `salary_base_rate` plus a contract premium in
		 * `salary_adjustments` on 2026-10-05 (migrations 0070 and 0071): one hourly
		 * number could not be a salary and an invoice at once.
		 */
		salary_employed: jsonb(),
		salary_freelance: jsonb(),
		/** Percentages by kind of job. Not applied since 2026-12-29 (`SalaryAdjustments`). */
		salary_adjustments: json(),
		email_digest_enabled: boolean().default(false),
		email_digest_frequency_days: integer().default(7),
		email_digest_min_score: integer().default(70),
		email_digest_last_sent_at: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		email_digest_preferred_hour: integer().default(9),
		email_digest_send_to: varchar({ length: 20 }).default('profile')
	},
	(table) => [
		index('profiles_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		index('profiles_profile_photo_idx').on(table.profile_photo_id),
		foreignKey({
			columns: [table.public_cv_version_id],
			foreignColumns: [profile_versions.id],
			name: 'profiles_public_cv_version_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.public_resume_version_id],
			foreignColumns: [profile_versions.id],
			name: 'profiles_public_resume_version_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.base_cv_version_id],
			foreignColumns: [profile_versions.id],
			name: 'profiles_base_cv_version_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.base_resume_version_id],
			foreignColumns: [profile_versions.id],
			name: 'profiles_base_resume_version_foreign'
		}).onDelete('set null'),
		// Both unpublish the site rather than block the delete: losing a version
		// or a theme is a reason for the site to go dark, not a reason the
		// applicant cannot delete their own row.
		foreignKey({
			columns: [table.public_portfolio_version_id],
			foreignColumns: [profile_versions.id],
			name: 'profiles_public_portfolio_version_foreign'
		}).onDelete('set null'),
		// Deleting a user reaps their profiles (and everything cascading off them).
		// Without this FK a hard-deleted user leaves orphaned profile rows the matcher
		// keeps picking up, crashing every cycle in the credit_balances upsert.
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'profiles_user_id_fkey'
		}).onDelete('cascade'),
		unique('profiles_slug_unique').on(table.slug)
	]
);

export const certificates = pgTable(
	'certificates',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }).notNull(),
		issuer: varchar({ length: 255 }),
		/** When it was issued. Named before expiry existed, and kept: every export format says `date`. */
		date: date(),
		/** When it lapses. Null is a certificate that does not expire, not an unknown date. */
		expiry_date: date(),
		/** What the issuer verifies it by (a PMP or Microsoft certification number). */
		credential_id: varchar({ length: 255 }),
		url: varchar({ length: 255 }),
		profile_id: integer().notNull(),
		/**
		 * Which documents print it, in the same vocabulary as every other tagged
		 * section: `resume` / `cv` / `portfolio`, a version slug, or any of them
		 * negated (see $lib/profile-visibility). Null prints it everywhere, which
		 * is how every certificate printed before the column existed.
		 */
		tags: json(),
		/**
		 * The certificate itself, as the applicant uploaded it: a PDF, or an image
		 * re-encoded to WebP. Private, like every `files` row but a template's
		 * artwork, and served only through the certificate's own download route.
		 * Set by that route's upload and nothing else: a writable file id is a
		 * way to point your own row at somebody else's file.
		 */
		file_id: uuid()
	},
	(table) => [
		index('idx_certificates_profile').using('btree', table.profile_id.asc().nullsLast()),
		index('certificates_file_idx').on(table.file_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'certificates_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'certificates_file_foreign'
		}).onDelete('set null')
	]
);

/**
 * What one certificate shows the applicant can do.
 *
 * Free text, one row per skill, the same shape as a side project's
 * technologies: a name the applicant types, ordered by `sort`. Not a link to
 * `tech_skills`, for the reason those are not either: a certificate names what
 * it covers ("Kubernetes", "risk management") whether or not the applicant
 * keeps that on their skills page.
 */
export const certificate_skills = pgTable(
	'certificate_skills',
	{
		id: serial().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		certificate_id: integer().notNull()
	},
	(table) => [
		index('certificate_skills_certificate_idx').on(table.certificate_id),
		foreignKey({
			columns: [table.certificate_id],
			foreignColumns: [certificates.id],
			name: 'certificate_skills_certificate_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Web pages related to a role, a role project or a side project, that are not
 * the entry's own site: the agency that built a project's front end, the
 * product it ran on, an article about it.
 *
 * The entry's own `url` / `website` prints on CVs and the portfolio. These
 * never print. They are for the applicant, who reads them before an interview,
 * and for the AI, which reads the `note` beside each one: "the agency that built
 * the app's front end" is a fact a story can use, where a bare URL would read as
 * the project's own site.
 *
 * A table of their own rather than a list column on each entry, because a
 * column there goes through the profile write layer's field kinds, the
 * assistant's contract and the change proposals, none of which has a shape for
 * a list of pairs. CASCADE on every subject: a link describes its entry and
 * means nothing without it. `profile_id` is there for ownership checks and for
 * the profile's own delete.
 */
export const related_links = pgTable(
	'related_links',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		work_experience_id: integer(),
		work_experience_project_id: integer(),
		side_project_id: integer(),
		url: varchar({ length: 2048 }).notNull(),
		// What the page is, and how it relates to the work, in the applicant's
		// words. Optional, but it is most of the value.
		note: text(),
		sort: integer().default(0).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('related_links_profile_idx').on(table.profile_id),
		index('related_links_work_experience_idx').on(table.work_experience_id),
		index('related_links_work_experience_project_idx').on(table.work_experience_project_id),
		index('related_links_side_project_idx').on(table.side_project_id),
		check(
			'related_links_one_subject',
			sql`num_nonnulls(${table.work_experience_id}, ${table.work_experience_project_id}, ${table.side_project_id}) = 1`
		),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'related_links_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.work_experience_id],
			foreignColumns: [work_experiences.id],
			name: 'related_links_work_experience_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.work_experience_project_id],
			foreignColumns: [work_experience_projects.id],
			name: 'related_links_work_experience_project_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.side_project_id],
			foreignColumns: [side_projects.id],
			name: 'related_links_side_project_foreign'
		}).onDelete('cascade')
	]
);

export type CollectedData = typeof collected_data.$inferSelect;

export type Education = typeof education.$inferSelect;

export type Highlights = typeof highlights.$inferSelect;

export type Languages = typeof languages.$inferSelect;

export type ProfileExports = typeof profile_exports.$inferSelect;

export type References = typeof references.$inferSelect;

export type ImportLogs = typeof import_logs.$inferSelect;

export type Profiles = typeof profiles.$inferSelect;

export type Certificates = typeof certificates.$inferSelect;
