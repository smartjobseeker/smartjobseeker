/**
 * Platforms, the tasks and runs that search them, and what a run logged.
 */
import {
	boolean,
	doublePrecision,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	serial,
	text,
	timestamp,
	unique,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { PreferredPlace } from '../../../data/places';
import type { FilterOutcome } from '../../../import-tasks/filter-outcome';
import type { RunKind, SiteCheck } from '../../../job-platforms/site-check';
import { api_keys, users } from './accounts';
import { profiles } from './profile';
import { jobs } from './jobs';

export const search_task_runs = pgTable(
	'search_task_runs',
	{
		id: serial().primaryKey().notNull(),
		search_task_id: integer().notNull(),
		status: varchar({ length: 50 }).notNull(),
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		jobs_found: integer(),
		error_message: text(),
		// Machine-readable cause of a terminal failure — one of FAILURE_KINDS
		// (`#lib/import-tasks/failure-kinds.ts`). error_message is the prose
		// a user reads and is free to be reworded; this is what code branches
		// on, so policies never depend on message wording. Null on runs that
		// didn't fail, and on rows written before the column existed.
		failure_kind: varchar({ length: 32 }),
		triggered_by: varchar({ length: 20 }).notNull(),
		bullmq_job_id: varchar({ length: 100 }),
		user_response: varchar({ length: 20 }),
		settings: jsonb(),
		verification_data: jsonb(),
		pending_action: jsonb(),
		// Which of the task's filters the run set on the site and which it could
		// not, as `import-runs/filter-outcome.ts` writes it. Null for a run that
		// filled in no search form, and on rows from before the column existed.
		filter_outcome: jsonb().$type<FilterOutcome>(),
		// Device the run executed on, resolved at enqueue (own or shared). Nullable:
		// historical rows and provider-driven runs that use no device stay null.
		// Powers exact per-device footprint accounting (device-rate-budget.ts).
		api_key_id: integer()
	},
	(table) => [
		index('search_task_runs_active_idx')
			.on(table.started_at)
			.where(sql`status IN ('stopping','queued','running','blocked')`),
		index('search_task_runs_search_task_id_started_at_idx').using(
			'btree',
			table.search_task_id.asc().nullsLast(),
			table.started_at.asc().nullsLast()
		),
		index('search_task_runs_api_key_id_started_at_idx').using(
			'btree',
			table.api_key_id.asc().nullsLast(),
			table.started_at.asc().nullsLast()
		),
		foreignKey({
			columns: [table.search_task_id],
			foreignColumns: [search_tasks.id],
			name: 'search_task_runs_search_task_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'search_task_runs_api_key_id_fkey'
		}).onDelete('set null')
	]
);

/**
 * The account a user has on a job platform: the email address or username
 * they sign in with, and nothing else. Owned by the human, not by any one
 * profile — multiple profiles of the same user share these by default.
 * Cross-user sharing goes through `credential_shares`.
 *
 * No secret lives here. The table held an encrypted password and security
 * answer until migration 0111 (2026-11-14) dropped them: the user signs in
 * in the browser on their own device, which keeps the session, and the
 * server never holds a platform password. The username stays because sites
 * that sign in with an emailed code need it typed before the verification
 * relay can answer, so such a site can be signed in to without the user.
 *
 * UNIQUE (user_id, platform_id, username) lets one user maintain multiple
 * accounts on the same platform (different angles, throwaway accounts) by
 * disambiguating on username.
 */
export const platform_credentials = pgTable(
	'platform_credentials',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		platform_id: integer().notNull(),
		username: varchar({ length: 255 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'platform_credentials_user_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'platform_credentials_platform_fkey'
		}).onDelete('cascade'),
		uniqueIndex('platform_credentials_user_platform_username_unique').on(
			table.user_id,
			table.platform_id,
			table.username
		)
	]
);

/**
 * Per-profile runtime state for a credential's use on a platform. Holds
 * status (signup_in_progress / active / locked / ...), last_login_at, and
 * the most recent login_error. The credential itself lives on
 * `platform_credentials`, joined via `platform_credential_id`.
 */
export const platform_profiles = pgTable(
	'platform_profiles',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('signup_in_progress').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		platform_id: integer(),
		platform_credential_id: integer(),
		last_login_at: timestamp({ withTimezone: true, mode: 'date' }),
		login_error: text()
	},
	(table) => [
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'platform_profiles_platform_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'platform_profiles_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_credential_id],
			foreignColumns: [platform_credentials.id],
			name: 'platform_profiles_credential_fkey'
		}).onDelete('set null')
	]
);

/**
 * Whether a device's browser is signed in to a job site, as the last run there
 * found it or the user said. No row is not a no: nothing has looked yet.
 * Per profile as well, since a device keeps separate cookies for each one.
 */
export const site_sign_ins = pgTable(
	'site_sign_ins',
	{
		profile_id: integer().notNull(),
		platform_id: integer().notNull(),
		api_key_id: integer().notNull(),
		/** False: looked, and nobody was signed in. No row: never looked. */
		signed_in: boolean().default(true).notNull(),
		/** When that was found. */
		signed_in_at: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		primaryKey({
			columns: [table.profile_id, table.platform_id, table.api_key_id],
			name: 'site_sign_ins_pkey'
		}),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'site_sign_ins_profile_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'site_sign_ins_platform_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'site_sign_ins_api_key_id_fkey'
		}).onDelete('cascade')
	]
);

export const job_platforms = pgTable(
	'job_platforms',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }).notNull(),
		url: varchar({ length: 255 }).notNull(),
		type: varchar({ length: 255 }),
		key: varchar({ length: 255 }).notNull(),
		login_page_url: varchar({ length: 255 }),
		/** A run signs in before it opens the jobs. For a site that hides its jobs, or
		 *  shows fewer of them, to a visitor who is not signed in. False leaves the
		 *  sign-in to the user: a run stops only if the site sends it to a sign-in page. */
		sign_in_first: boolean().default(false).notNull(),
		/** Direct URL to the platform's search entry page (the page that hosts
		 *  the keyword input + initial filter UI). Used by the search-form
		 *  scraper to navigate before identifying form fields. Falls back to
		 *  the platform's `url` when null. Example: LinkedIn's would be
		 *  `https://www.linkedin.com/jobs/`. */
		search_page_url: varchar({ length: 512 }),
		/** Optional results-URL template carrying the keywords directly, e.g.
		 *  `https://www.upwork.com/nx/search/jobs/?q={query}`. `{query}` is
		 *  replaced with the URL-encoded search term. When set, the search-form
		 *  scraper navigates here instead of typing into the entry form and
		 *  guessing at a submit button; filters are still applied by identifying
		 *  the results page, exactly as when the form is driven.
		 *
		 *  Set this for platforms whose entry-page submit is unreliable. Upwork
		 *  is the motivating case: the accessible name "Search" belongs to both
		 *  the header search box and a left-nav item, so whenever identification
		 *  reports a submit button the scraper clicks the nav one, navigating
		 *  away without searching and returning a page of unfiltered jobs that is
		 *  indistinguishable from success (runs 1047/1049/1050/1051/1059; run
		 *  1058 succeeded only because nothing was identified and it fell back to
		 *  pressing Enter). */
		search_url_template: varchar({ length: 512 }),
		// Phase 1 usage signals — incremented when a search_task_run on this
		// platform reaches a terminal state. See planning/JOB-PLATFORM-SIGNALS.md
		// for the full multi-phase plan.
		success_count: integer().default(0).notNull(),
		failure_count: integer().default(0).notNull(),
		last_success_at: timestamp({ withTimezone: true, mode: 'date' }),
		last_failure_at: timestamp({ withTimezone: true, mode: 'date' }),
		// Aggregated record of which canonical (filter, value_key) pairs the
		// scraper has *tried* to apply on this platform but failed to find on
		// the search form. Merged (union) on every run; never cleared
		// automatically. A run leaves the listed values out of its form pass.
		// Keys are SearchFilterName, values are arrays of canonical value_keys
		// observed-as-missing.
		unsupported_filters: jsonb().$type<Record<string, string[]>>().default({}).notNull(),
		unsupported_filters_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** Who added this platform through the import-task form, null for the
		 *  admin-curated ones. This table is global — a row created by one user
		 *  is visible to every query that does not filter — so the add-task
		 *  dropdown offers `status = 'published' OR created_by_user_id = me`.
		 *  Before this column existed, the stopgap was to create user platforms
		 *  as `draft` and union in whatever the profile's own tasks referenced,
		 *  which kept them private but could not say whose they were.
		 *
		 *  `set null` rather than `cascade`: deleting the person who first
		 *  pasted a URL must not delete a platform that other users' tasks and
		 *  jobs may now reference. The row simply becomes unowned. */
		created_by_user_id: text(),
		/** How jobs reach us from this platform. `browser` is the scraper: a
		 *  search task opens the site in a browser and reads the results page.
		 *  `feed` is an ATS whose public JSON boards the worker sweeps into
		 *  `ats_postings`; a search task on a feed platform queries that corpus
		 *  and promotes its hits into `jobs`, with no browser, device or login.
		 *  The task form hides the sign-in and device sections for a feed
		 *  platform. See planning/ATS-FEEDS.md. */
		fetch_mode: varchar({ length: 16 }).default('browser').notNull()
	},
	(table) => [
		unique('job_platforms_key_unique').on(table.key),
		index('idx_job_platforms_created_by_user').using(
			'btree',
			table.created_by_user_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: 'job_platforms_created_by_user_id_fkey'
		}).onDelete('set null')
	]
);

// Audit log of platform edits made via the admin UI. One row per changed
// field per save — lets us trace e.g. "this template changed two weeks ago
// and scrapes started failing yesterday" without bolting full row-level
// auditing onto every table.
export const job_platform_changes = pgTable(
	'job_platform_changes',
	{
		id: serial().primaryKey().notNull(),
		platform_id: integer().notNull(),
		field: varchar({ length: 64 }).notNull(),
		old_value: text(),
		new_value: text(),
		changed_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
		changed_by_user_id: text()
	},
	(table) => [
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'job_platform_changes_platform_id_fk'
		}).onDelete('cascade')
	]
);

export const search_task_run_items = pgTable(
	'search_task_run_items',
	{
		id: serial().primaryKey().notNull(),
		run_id: integer().notNull(),
		position: integer().notNull(),
		clickable_id: integer(),
		title: varchar({ length: 500 }),
		company: varchar({ length: 255 }),
		location: varchar({ length: 255 }),
		source_url: varchar({ length: 2048 }),
		status: varchar({ length: 50 }).default('pending').notNull(),
		status_message: text(),
		job_id: integer(),
		was_created: boolean(),
		created_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow(),
		processed_at: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('idx_search_task_run_items_run_status').using(
			'btree',
			table.run_id.asc().nullsLast(),
			table.status.asc().nullsLast()
		),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_search_run_items_job_id_fkey'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'search_task_run_items_run_id_fkey'
		}).onDelete('cascade')
	]
);

/**
 * Admin-triggered platform-discovery runs. The admin first creates a
 * job_platforms row with name + base URL; this run then navigates that
 * URL, LLM-analyses the DOM to identify the login link and search
 * entry, submits a probe search, and records a draft template. Applying
 * the findings updates the platform's login_page_url and creates a
 * Generic-search preset on it.
 */
export const search_form_probe_runs = pgTable(
	'search_form_probe_runs',
	{
		id: serial().primaryKey().notNull(),
		/** Platform this run augments. Discovery always operates on an existing
		 *  job_platforms row — admin first creates the platform with name + base
		 *  URL, then triggers discovery to fill in login_page_url + a preset. */
		platform_id: integer().notNull(),
		/** `form_test` fills the search form in and submits it, `site_check` only
		 *  reads the page (lib/job-platforms/site-check.ts). */
		kind: varchar({ length: 20 }).$type<RunKind>().notNull().default('form_test'),
		/** The import task whose owner set up the site they added. Null for a run by
		 *  an admin, and for a user's setup whose task was deleted: that one stays a
		 *  day, to count toward the day's setups, and then goes, since it says who
		 *  looked at which site (pruneOrphanedSiteSetups in site-setup.ts). */
		search_task_id: integer(),
		/** Snapshot of the platform's URL at the moment the run was queued. */
		target_url: text().notNull(),
		/** queued | running | success | error | cancelled */
		status: varchar({ length: 50 }).notNull().default('queued'),
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		error_message: text(),
		/** User-id of whoever started the run. */
		triggered_by_user_id: text(),
		/** Credential to use for login, drawn from platform_credentials.
		 *  Optional — if null, discovery proceeds without login (and gated sites
		 *  may fail to expose their jobs link). */
		platform_credential_id: integer(),
		/** Device (api_keys row) the discovery should run on. Optional — if
		 *  null, the worker uses the default browser provider. Setting this
		 *  routes the session through the tunnel to the user's local browser. */
		sjsbrowser_api_key_id: integer(),
		bullmq_job_id: varchar({ length: 100 }),
		/** Draft output from the worker. Shape:
		 *   { platform_name, platform_key, search_page_url, search_url_template,
		 *     applicable_hint, params, notes[] }
		 *  `params` matches `job_platform_search_presets.params` so apply can write
		 *  it straight onto the preset. */
		findings: jsonb()
			.$type<{
				platform_name?: string;
				platform_key?: string;
				search_page_url?: string | null;
				search_url_template?: string | null;
				applicable_hint?: string | null;
				params?: Record<
					string,
					| { multi: false; options: Record<string, string> }
					| {
							multi: true;
							param: string;
							sep: string;
							options: Record<string, string>;
					  }
				>;
				notes?: string[];
				/** What a run of kind `site_check` found. */
				site_check?: SiteCheck;
			}>()
			.default({})
			.notNull(),
		/** Set when the admin applies the findings (timestamp acts as boolean). */
		applied_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		/** Legacy column from the original create-on-apply design — kept for now
		 *  so old rows still resolve. Mirrors platform_id post-migration. */
		applied_platform_id: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'search_form_probe_runs_platform_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.search_task_id],
			foreignColumns: [search_tasks.id],
			name: 'search_form_probe_runs_search_task_id_fkey'
			// Not cascade: a user's setups are counted by these rows, and deleting
			// the task would let the next one start at once (site-setup.ts).
		}).onDelete('set null'),
		index('search_form_probe_runs_search_task_id_idx').on(table.search_task_id)
	]
);

/**
 * Worker-emitted log lines for a platform-discovery run. Parallels
 * scraper_logs (which is keyed to search_task_runs).
 */
export const search_form_probe_logs = pgTable(
	'search_form_probe_logs',
	{
		id: serial().primaryKey().notNull(),
		discovery_run_id: integer().notNull(),
		level: varchar({ length: 10 }).notNull(),
		message: text().notNull(),
		timestamp: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('search_form_probe_logs_run_id_timestamp_idx').using(
			'btree',
			table.discovery_run_id.asc().nullsLast(),
			table.timestamp.asc().nullsLast()
		),
		foreignKey({
			columns: [table.discovery_run_id],
			foreignColumns: [search_form_probe_runs.id],
			name: 'search_form_probe_logs_run_id_fkey'
		}).onDelete('cascade')
	]
);

/**
 * HTML debug data for platform discovery runs. Stores both raw and
 * stripped HTML captured during discovery analysis for debugging LLM issues.
 */
export const search_form_probe_debug = pgTable(
	'search_form_probe_debug',
	{
		id: serial().primaryKey().notNull(),
		/** Discovery run this debug data belongs to */
		discovery_run_id: integer().notNull(),
		/** Stage of discovery: 'search' or 'results' */
		stage: varchar({ length: 20 }).notNull(),
		/** URL of the page when HTML was captured */
		page_url: text().notNull(),
		/** Raw HTML from the browser */
		raw_html: text().notNull(),
		/** Stripped HTML that was sent to the LLM for analysis */
		stripped_html: text().notNull(),
		/** When this debug data was captured */
		captured_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('search_form_probe_debug_run_id_idx').using(
			'btree',
			table.discovery_run_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.discovery_run_id],
			foreignColumns: [search_form_probe_runs.id],
			name: 'search_form_probe_debug_run_id_fkey'
		}).onDelete('cascade')
	]
);

// Hierarchical action groupings within a scraper run. A step opens when the
// scraper enters a logical unit of work ("login", "apply filter", "import
// job") and closes when it finishes. Steps nest via parent_step_id so a UI
// can render the run as a collapsible tree. Each scraper_logs row may
// reference a step via step_id; lines outside any step attach to the run
// root.
export const scraper_log_steps = pgTable(
	'scraper_log_steps',
	{
		id: serial().primaryKey().notNull(),
		run_id: integer().notNull(),
		parent_step_id: integer(),
		name: text().notNull(),
		// status NULL = still running (or the process died before close). Closed
		// steps carry 'success' | 'error' | 'skipped'.
		status: varchar({ length: 10 }),
		error_message: text(),
		// Arbitrary structured payload attached to the step. Filter heuristics
		// store {canonical, candidates, chosen, score}; item-import steps store
		// {item_id, position}; decisions store {candidates, chosen, reason}.
		metadata: jsonb(),
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('scraper_log_steps_run_id_started_idx').using(
			'btree',
			table.run_id.asc().nullsLast(),
			table.started_at.asc().nullsLast()
		),
		index('scraper_log_steps_parent_idx').using('btree', table.parent_step_id.asc().nullsLast()),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'scraper_log_steps_run_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.parent_step_id],
			foreignColumns: [table.id],
			name: 'scraper_log_steps_parent_step_id_fkey'
		}).onDelete('cascade')
	]
);

export const scraper_logs = pgTable(
	'scraper_logs',
	{
		id: serial().primaryKey().notNull(),
		run_id: integer().notNull(),
		level: varchar({ length: 10 }).notNull(),
		message: text().notNull(),
		timestamp: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		// Filename of a debug screenshot captured at the moment this log row was
		// written. Only populated when the owning search_task had
		// debug_screenshots enabled at run time. File lives under
		// /data/scraper-screenshots/<task_id>/<run_id>/<this>.
		screenshot_path: varchar({ length: 255 }),
		// Which process emitted the log. 'cloud' = the worker; 'tunnel' = forwarded
		// from the user's tunnel-client over the WebSocket. Lets the debug UI
		// interleave both views and tag them visually.
		source: varchar({ length: 20 }).default('cloud').notNull(),
		// Intended consumer. 'dev' is the staff debug view; 'user' is surfaced in
		// the customer-facing run status. Default 'dev' so opting into user-facing
		// is explicit at each log site.
		audience: varchar({ length: 10 }).default('dev').notNull(),
		// Owning step, if the log was emitted inside one. NULL = run-root line.
		step_id: integer(),
		// Free-form structured payload — same usage pattern as scraper_log_steps.metadata.
		metadata: jsonb()
	},
	(table) => [
		index('scraper_logs_timestamp_idx').on(table.timestamp),
		index('scraper_logs_run_id_timestamp_idx').using(
			'btree',
			table.run_id.asc().nullsLast(),
			table.timestamp.asc().nullsLast()
		),
		index('scraper_logs_step_id_idx').using('btree', table.step_id.asc().nullsLast()),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'scraper_logs_run_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.step_id],
			foreignColumns: [scraper_log_steps.id],
			name: 'scraper_logs_step_id_fkey'
		}).onDelete('set null')
	]
);

export const search_tasks = pgTable(
	'search_tasks',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 50 }).default('idle'),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		last_run: timestamp({ withTimezone: true, mode: 'date' }),
		search_url: text(),
		platform_id: integer(),
		navigation_type: varchar({ length: 255 }),
		stripped_html: text(),
		last_run_jobs_found: integer(),
		is_active: boolean().default(true).notNull(),
		status_message: varchar({ length: 255 }),
		platform_profile_id: integer(),
		max_jobs: integer(),
		browser_provider: varchar({ length: 20 }),
		search_term: varchar({ length: 500 }),
		skip_existing: boolean().default(false).notNull(),
		skip_first: integer(),
		stop_after_duplicates: integer(),
		keep_minimized: boolean().default(true),
		ui_preferences: jsonb().default({}),
		extracted_jobs_json: text(),
		note: varchar({ length: 500 }),
		schedule_interval_hours: integer(),
		schedule_preferred_hour: integer().default(9),
		next_scheduled_run: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		sjsbrowser_api_key: integer(),
		// "manual" (sign in: the user in the browser, or the run typing the
		// account's email for a site that sends a code) or "none". "auto", which
		// typed a server-held password, retired in migration 0111.
		login_mode: varchar({ length: 10 }).default('manual').notNull(),
		// Where to search, as the user typed it when no place fits ("Bay Area
		// hybrid"), or a feed task's countries from before the picker. With
		// `search_places` set, a feed run reads its countries from those and
		// this text only for the word "remote" (planning/STRUCTURED-LOCATIONS.md).
		search_location: text(),
		// Where to search, as the user picked it from the gazetteer: a browser
		// task one place (its board has one location box), a feed task any
		// number. Null until picked or backfilled.
		search_places: jsonb().$type<PreferredPlace[]>(),
		// A feed task's "remote postings from any country too", next to its
		// places. Replaces the word "remote" in `search_location`, which the
		// feed run still reads for older tasks and imported settings.
		search_remote_anywhere: boolean().default(false).notNull(),
		// User-selected canonical filter values. Single-select filters: a value_key
		// string (e.g. { sort_by: "newest" }). Multi-select filters: an array
		// (e.g. { work_location: ["remote", "hybrid"] }). Consumed at scrape time
		// by the search-form configure step.
		search_filters: jsonb().$type<Record<string, string | string[]>>().default({}).notNull(),
		// Staff-only debugging toggle. When true the scraper snapshots the page
		// after each human-action primitive (click/type/scroll) and stores the
		// path on the resulting scraper_logs row. Off by default.
		debug_screenshots: boolean().default(false).notNull(),
		// When the user explicitly paused this task via the list toggle. Null means
		// "never user-paused", which is what lets `auth-block` re-activate a task
		// by itself once a blocked login recovers; a set value means hands off,
		// because that promotion must never override a deliberate pause. Cleared
		// when the user re-activates.
		user_paused_at: timestamp({ withTimezone: true, mode: 'date' }),
		// The three columns below track a task stuck at the platform's login —
		// see $lib/import-tasks/failure-policy for what counts as stuck and why
		// the response is to retry less often rather than to give up.
		//
		// The FailureKind of the block currently in effect, null when the task
		// isn't blocked. Kept as the kind rather than a rendered sentence so the
		// UI can show the specific remedy (complete a device check / update the
		// password / accept new terms) and re-word it freely.
		auth_block_kind: varchar({ length: 32 }),
		// When the user was last told about it. Compared against the *start* of
		// the current failure streak, so one notification is sent per episode
		// rather than per failed run, and a fresh block after a recovery
		// notifies again.
		auth_block_notified_at: timestamp({ withTimezone: true, mode: 'date' }),
		// Set only on the escalation: after a month of continuous failure the
		// task is switched off rather than retried forever. Deliberately not
		// user_paused_at — that column means "the user made a deliberate
		// choice", and the reconciler reads it as hands-off. This one means the
		// opposite: the user hasn't decided anything yet and is being asked to.
		//
		// All three clear when a run succeeds, or when the user re-activates.
		auto_disabled_at: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('search_tasks_next_run_idx')
			.on(table.next_scheduled_run)
			.where(sql`is_active AND schedule_interval_hours IS NOT NULL`),
		index('idx_search_tasks_platform_profile').using(
			'btree',
			table.platform_profile_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'search_tasks_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_id],
			foreignColumns: [job_platforms.id],
			name: 'search_tasks_platform_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.platform_profile_id],
			foreignColumns: [platform_profiles.id],
			name: 'search_tasks_platform_profile_id_fkey'
		}),
		foreignKey({
			columns: [table.sjsbrowser_api_key],
			foreignColumns: [api_keys.id],
			name: 'search_tasks_sjsbrowser_api_key_fkey'
		}).onDelete('set null')
	]
);

export const search_tasks_job_sites = pgTable(
	'search_tasks_job_sites',
	{
		id: serial().primaryKey().notNull(),
		search_tasks_id: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.search_tasks_id],
			foreignColumns: [search_tasks.id],
			name: 'search_tasks_job_sites_search_tasks_id_foreign'
		}).onDelete('cascade')
	]
);

export const scraper_agent_iterations = pgTable(
	'scraper_agent_iterations',
	{
		id: serial().primaryKey().notNull(),
		session_id: integer().notNull(),
		iteration: integer().notNull(),
		run_id: integer(),
		run_status: varchar({ length: 50 }),
		items_total: integer(),
		items_completed: integer(),
		items_error: integer(),
		success_pct: doublePrecision(),
		claude_analysis: text(),
		claude_changes: text(),
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		stage: varchar({ length: 30 }),
		goal_evaluation: text(),
		goal_met: boolean(),
		prompt: text()
	},
	(table) => [
		index('scraper_agent_iterations_session_id_iteration_idx').using(
			'btree',
			table.session_id.asc().nullsLast(),
			table.iteration.asc().nullsLast()
		),
		foreignKey({
			columns: [table.session_id],
			foreignColumns: [scraper_agent_sessions.id],
			name: 'scraper_agent_iterations_session_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'scraper_agent_iterations_run_id_fkey'
		}).onDelete('set null')
	]
);

export const scraper_agent_sessions = pgTable(
	'scraper_agent_sessions',
	{
		id: serial().primaryKey().notNull(),
		search_task_id: integer().notNull(),
		status: varchar({ length: 20 }).default('active').notNull(),
		max_iterations: integer().default(10).notNull(),
		current_iteration: integer().default(0).notNull(),
		claude_session_id: varchar({ length: 255 }),
		system_prompt: text(),
		error_message: text(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		updated_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		run_first: boolean().default(false).notNull(),
		goal: text().notNull(),
		pending_hint: text(),
		needs_input: text()
	},
	(table) => [
		index('scraper_agent_sessions_search_task_id_idx').using(
			'btree',
			table.search_task_id.asc().nullsLast()
		),
		index('scraper_agent_sessions_status_idx').using('btree', table.status.asc().nullsLast()),
		foreignKey({
			columns: [table.search_task_id],
			foreignColumns: [search_tasks.id],
			name: 'scraper_agent_sessions_search_task_id_fkey'
		}).onDelete('cascade')
	]
);

export type SearchTaskRuns = typeof search_task_runs.$inferSelect;

export type PlatformProfiles = typeof platform_profiles.$inferSelect;

export type PlatformCredentialsRow = typeof platform_credentials.$inferSelect;

export type JobPlatforms = typeof job_platforms.$inferSelect;

export type SearchTaskRunItems = typeof search_task_run_items.$inferSelect;

export type ScraperLogs = typeof scraper_logs.$inferSelect;

export type ScraperLogSteps = typeof scraper_log_steps.$inferSelect;

export type SearchTasks = typeof search_tasks.$inferSelect;

export type SearchTasksJobSites = typeof search_tasks_job_sites.$inferSelect;

export type ScraperAgentIterations = typeof scraper_agent_iterations.$inferSelect;

export type ScraperAgentSessions = typeof scraper_agent_sessions.$inferSelect;
