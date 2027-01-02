/**
 * Postings, who holds them, how they match, and the feeds and places they come with.
 */
import {
	bigint,
	boolean,
	date,
	doublePrecision,
	foreignKey,
	index,
	integer,
	json,
	jsonb,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { SkipReason } from '../../../match-recommendation';
import type { SalaryMode } from '../../../salary/settings';
import type { PreferredPlace } from '../../../data/places';
import type { JobRequirement, RequirementMiss } from '../../../job-requirements';
import type { PreferencePart } from '../../../preference-fit';
import type { AvoidWorkAnswers } from '../../../avoid-work';
import { profiles } from './profile';
import { ai_chats } from './assistant';
import { files } from './files';
import { job_platforms } from './scraping';
import { users } from './accounts';
import { tsvector } from './column-types';

/** `job_importers.source`: how a job reached a profile. */
export type ImportSource = 'task' | 'manual' | 'corpus';

export const match_config = pgTable(
	'match_config',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		job_types: json(),
		experience_levels: json(),
		work_location: json(),
		/**
		 * Preferred Locations typed before the picker, kept only for the texts
		 * that are not a place (yet): the backfill (cloud
		 * `scripts/backfill-places.ts`) moves every text it is sure of into
		 * `places` and leaves the rest here, and every reader reads both.
		 * Nothing writes a new text here.
		 */
		locations: json(),
		/**
		 * Preferred Locations, as the user picked them from the gazetteer
		 * (planning/STRUCTURED-LOCATIONS.md). Null until picked or backfilled.
		 */
		places: jsonb().$type<PreferredPlace[]>(),
		profile_id: integer().notNull(),
		name: varchar({ length: 255 }),
		remote_only: boolean().default(false).notNull(),
		/**
		 * Leave out jobs whose posted pay is below their Salary Prep ask, by more
		 * than `below_ask_tolerance_pct`: from the job list unless it says
		 * otherwise, from Home's top matches and from the email digest. Jobs that
		 * state no pay, or state it in a way that cannot be read, always stay.
		 * See `job_matches.pay_ratio`.
		 */
		hide_below_ask: boolean().default(false).notNull(),
		below_ask_tolerance_pct: integer().default(10).notNull(),
		/**
		 * Corpus picks (planning/CORPUS-MATCHING.md): each night the worker picks
		 * up to ten career-site postings for this profile and
		 * imports them as `job_importers.source = 'corpus'`. Off stops the nightly
		 * run and leaves the jobs found so far.
		 */
		corpus_picks_enabled: boolean().default(true).notNull(),
		/** Not read since 2027-01-02: the number is the same for everyone. */
		corpus_picks_per_day: integer().default(10).notNull(),
		/**
		 * Remote jobs fenced to other countries count as within reach ("Remote
		 * (Canada)", "US only"): for a contractor who works for companies
		 * abroad. Off, the picks rank such a job out of reach.
		 */
		remote_abroad: boolean().default(false).notNull(),
		/**
		 * Kinds of work they don't want ("Defence", "Sales"), a word or two each
		 * (`#lib/avoid-work.ts`). A job that is one scores lower through
		 * `job_matches.preference_fit`; it is never filtered out. Null for none.
		 */
		avoid_work: jsonb().$type<string[]>(),
		/**
		 * What the picks read off the profile and these settings (titles, skill
		 * phrases, levels, places, work mode, job types), hashed, as of the last
		 * first batch or change re-run. A profile edit that changes it queues a
		 * re-run, at most once an hour (`corpus_rerun_at`); one that does not (a
		 * story, a cheat sheet) costs nothing. `corpus_checked_at` is when the
		 * worker last compared it, so an unchanged profile is not loaded again.
		 */
		corpus_fingerprint: text(),
		corpus_checked_at: timestamp({ withTimezone: true, mode: 'date' }),
		corpus_rerun_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * The other titles this person's work is advertised under, which the picks
		 * search for besides the profile's own (the `suggest_job_titles` prompt, in
		 * cloud `corpus-match/titles.ts`). `from` is a hash of what the model was
		 * told, so that it is asked again once that has changed. Null before the
		 * first search.
		 */
		corpus_titles: jsonb().$type<{ from: string; titles: string[] }>()
	},
	(table) => [
		index('match_config_profile_id_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'match_config_profile_foreign'
		}).onDelete('cascade')
	]
);

export const job_matches = pgTable(
	'job_matches',
	{
		id: serial().primaryKey().notNull(),
		score: integer().default(0).notNull(),
		reasoning: text(),
		skill_match_percentage: integer(),
		strengths: json(),
		gaps: json(),
		/**
		 * Why the job has no real score: it failed the eligibility check before any
		 * model saw it. Null for a scored match, whose recommendation word is read
		 * off `score` (`#lib/match-recommendation.ts`) rather than stored.
		 */
		skip_reason: varchar({ length: 32 }).$type<SkipReason>(),
		job_date_updated_when_matched: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		job_id: integer().notNull(),
		profile_id: integer().notNull(),
		llm_prompt: text(),
		ai_chat_scoring: integer(),
		matched_skills: json(),
		/**
		 * How each entry in `matched_skills` came to be there — one
		 * `SkillProvenance` per matched skill (`job/match-utils.ts`).
		 *
		 * A sibling column rather than a richer `matched_skills`, deliberately:
		 * that array is read in nineteen files, and changing its shape is a
		 * rewrite rather than a feature. Nullable, so every row scored before this
		 * existed stays valid and the UI falls back to showing no attribution.
		 * Details fill in as jobs re-score; there is nothing to backfill, because
		 * the provenance of a match made under the old code is not recoverable.
		 */
		matched_skill_details: jsonb(),
		/**
		 * Gaps the profile is one `related` hop from — "they asked for Kubernetes,
		 * you have Docker". One `AdjacentSkill` per UNMATCHED job skill that has
		 * one.
		 *
		 * Separate from `matched_skill_details` on purpose and not merely for
		 * tidiness: that column hangs off `matched_skills`, so anything written
		 * there reads as matched, and `related` is symmetric — Docker does not
		 * imply Kubernetes. These skills are still gaps, still cost the applicant
		 * the same score, and `MATCHING_RELATIONS` still excludes the edge they
		 * came from. See `relatedTo` in job/skill-ontology.ts.
		 */
		adjacent_skills: jsonb(),
		match_summary: text(),
		/**
		 * How Jev judged the job, factor by factor (`ScoreFactors`,
		 * ai-chat/match-decisions.ts), when Jev scored it. Null when the
		 * `score_job_match` prompt did, which writes its own summary, strengths and
		 * gaps.
		 *
		 * Jev writes no text, so a match it scored keeps those three null until
		 * someone opens the job, and the explanation is then written from these
		 * answers and the final score (ai-chat/match-explanation.ts). Re-scoring
		 * writes the row again, text included, so a new score never carries the
		 * old score's explanation.
		 */
		score_factors: jsonb(),
		/**
		 * The preferences a job the applicant added by hand falls outside of
		 * (work arrangement, employment type, experience level), one sentence
		 * each, as `checkEligibility` words them. Null for every other job.
		 *
		 * A job from an import task that misses a preference is filtered out
		 * before scoring. One the applicant added themselves is scored anyway,
		 * since they chose it, and the job page shows these next to the score
		 * (planning/ADD-JOBS-BY-HAND.md in the ops repo).
		 */
		preference_misses: jsonb().$type<string[]>(),
		/**
		 * Set when this score is deliberately invalidated (rescrape changed the
		 * job's skills, user hit re-match, staff re-parsed it). The matcher treats
		 * such a row as work; `upsertJobMatch` clears it after re-scoring.
		 *
		 * Invalidation used to DELETE the row, which made three states
		 * indistinguishable: never scored, deliberately invalidated, and lost to a
		 * bug. All three read as "no row", so the matcher could not tell a genuine
		 * re-match request from an accidental disappearance — and re-scoring costs
		 * an LLM call each time. Keeping the row also means the UI shows the
		 * previous score while the new one is computed, instead of blanking.
		 */
		rescore_requested_at: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		/**
		 * Whether the job pays what this profile asks: the top of its posted pay
		 * as a share of the Salary Prep ask that applies to it (1 meets it, 0.5
		 * pays half), and which ask that was, `employed` or `freelance`. Null
		 * when the two cannot be compared, which is about half of all postings
		 * (no pay stated), and null is never filtered out.
		 *
		 * Worked out by `lib/salary/pay-fit.ts` and kept current by
		 * `refreshPayFit` (`server/salary/pay-fit-store.ts`): when a match is
		 * written, when the asks or a job's pay change, and by the worker every
		 * few hours. The tolerance is NOT in here: Job Preferences'
		 * `below_ask_tolerance_pct` is applied when reading, so changing it
		 * needs no rewrite. Never part of `score`; `preference_fit` reads it.
		 */
		pay_ratio: doublePrecision(),
		pay_ask: varchar({ length: 16 }).$type<SalaryMode>(),
		/**
		 * The posting's formal requirements (`jobs.requirements`) this profile does
		 * not show it meets, hard misses first: a degree it lacks, a language it
		 * does not speak, a permit to check. Null when the posting's requirements
		 * have not been read; an empty list when the profile meets them all.
		 *
		 * Judged in code (`judgeRequirements`, lib/job-requirements.ts), and kept
		 * current by `refreshRequirementFit` (server/jobs/requirement-fit.ts):
		 * when a match is written, when the profile's education or languages
		 * change, and by the worker every few hours.
		 */
		requirement_misses: jsonb().$type<RequirementMiss[]>(),
		/**
		 * The score before a hard miss capped it (`capScore`), so that a profile
		 * edit can lift or lower the cap without scoring the job again. Null for a
		 * row scored before requirements were judged; `score` is then the
		 * uncapped score too.
		 */
		score_uncapped: integer(),
		/**
		 * How well the job fits what the applicant wants, 10 to 100: pay, place,
		 * work mode, job type, level and kind of work (`#lib/preference-fit.ts`).
		 * Null when the profile has no preference set. `preference_parts`
		 * is what it is made of, for the page to show.
		 *
		 * Worked out in code, never by a model (the kind of work reads the answers
		 * in `avoid_work`), and kept current by
		 * `refreshPreferenceFit` (server/job/preference-fit-store.ts): when a match
		 * is written, when the preferences or the asks change, and by the worker
		 * every few hours.
		 */
		preference_fit: integer(),
		preference_parts: jsonb().$type<PreferencePart[]>(),
		/**
		 * How likely the job is each kind of work in `match_config.avoid_work`, as
		 * Jev answered (job/avoid-work-store.ts). Kept per kind, so that adding one
		 * asks only about that one and removing one asks nothing. Emptied when the
		 * job is scored again, since the posting may have changed.
		 */
		avoid_work: jsonb().$type<AvoidWorkAnswers>(),
		/**
		 * The number a list shows and sorts on: `score` (how well the profile fits
		 * the job) times `preference_fit` (how well the job fits the applicant).
		 * Generated, so no writer of either can leave it behind. 0 only when
		 * `score` is, since 0 means "not a match" wherever it is read.
		 */
		total_score: integer()
			.generatedAlwaysAs(
				sql`CASE WHEN score <= 0 THEN 0 ELSE GREATEST(1, ROUND(score * COALESCE(preference_fit, 100) / 100.0))::integer END`
			)
			.notNull()
	},
	(table) => [
		index('job_matches_ai_chat_scoring_idx').on(table.ai_chat_scoring),
		index('job_matches_profile_score_idx').on(table.profile_id, table.score.desc()),
		index('job_matches_profile_total_score_idx').on(table.profile_id, table.total_score.desc()),
		// One row per profile and job. Unique since 2026-12-05: until then two
		// scorers racing on a pair could each insert a row, and nothing below the
		// application stopped it (see job/match-claim.ts for the
		// race, and upsertJobMatch for the insert that now lands on this index).
		uniqueIndex('job_matches_profile_id_job_id_key').using(
			'btree',
			table.profile_id.asc().nullsLast(),
			table.job_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.ai_chat_scoring],
			foreignColumns: [ai_chats.id],
			name: 'job_matches_ai_chat_scoring_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_matches_job_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'job_matches_profile_foreign'
		}).onDelete('cascade')
	]
);

export const job_resources = pgTable(
	'job_resources',
	{
		id: serial().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		url: varchar({ length: 255 }),
		file_id: uuid(),
		job_id: integer().notNull()
	},
	(table) => [
		index('job_resources_file_idx').on(table.file_id),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'job_resources_file_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_resources_job_foreign'
		}).onDelete('cascade')
	]
);

export const jobs = pgTable(
	'jobs',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		source_url: varchar({ length: 2048 }),
		/**
		 * What else the site knows this posting by, as `postingKey` gives it
		 * (jobs/same-posting.ts): a posting put up again gets a new number, and
		 * without the numbers it had an import opens the same one every time.
		 */
		other_posting_keys: text().array().default([]).notNull(),
		title: varchar({ length: 255 }),
		job_description: text(),
		job_poster: varchar({ length: 255 }),
		company_description: text(),
		date_posted: date(),
		/**
		 * The last day applications are taken, when the posting says. Read by
		 * `extract_job_data` from the posting itself (agency overviews nearly
		 * always carry one); null when it names none. Nothing acts on it yet:
		 * the reminder before it passes is BACKLOG's "Openings that close on a
		 * date" (sjs-ops planning/ADD-JOBS-BY-HAND.md, Phase 2).
		 */
		closes_on: date(),
		salary_min: integer(),
		salary_max: integer(),
		salary_currency: varchar({ length: 255 }),
		salary_period: varchar({ length: 255 }),
		import_error: text(),
		last_scraped: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		office_location: varchar({ length: 255 }),
		scrape_count: integer().default(0),
		job_types: json(),
		experience_levels: json(),
		work_location: json(),
		source_html_stripped: text(),
		job_platform_id: integer(),
		ai_chat_extraction: integer(),
		company: varchar({ length: 255 }),
		skills_required: json(),
		skills_preferred: json(),
		responsibilities: jsonb(),
		soft_skills: jsonb(),
		rescrape_status: varchar({ length: 50 }),
		rescrape_message: text(),
		region: varchar({ length: 50 }),
		salary_duration_weeks: doublePrecision(),
		/**
		 * True when the job was entered by hand (e.g. via the "New application"
		 * form) rather than imported by the scraper. Orthogonal to job_platform_id:
		 * a manual job may still carry a real platform when a known URL was given.
		 */
		created_manually: boolean().default(false).notNull(),
		/**
		 * A shortened `job_description`, for prompts that have to fit it into a
		 * budget beside other evidence. Null on the ~97% of postings short enough
		 * not to need one — see jobs/compact-description.ts for the threshold and
		 * why this is generated on demand rather than at import.
		 *
		 * NOT a replacement for `job_description`, which stays the record of what
		 * was posted. Match scoring deliberately keeps reading the full text: a
		 * summary would make every new score incomparable with every old one, and
		 * the description is only 3-4% of that prompt anyway.
		 */
		description_compact: text(),
		/**
		 * SHA-256 of the `job_description` this was made from, so an edited posting
		 * regenerates instead of serving a summary of text that no longer exists.
		 * The same hash-gating the embeddings use.
		 */
		description_compact_hash: varchar({ length: 64 }),
		/**
		 * 'done' | 'skipped' | 'failed'. Null means never attempted; `skipped` is a
		 * posting under the threshold, recorded so that "short enough not to
		 * bother" and "we never looked" stay different answers. `failed` stops a
		 * posting that breaks the model retrying on every generation.
		 */
		description_compact_status: varchar({ length: 50 }),
		/**
		 * The formal requirements the posting states: education, languages,
		 * certificates, permits, licences, clearances (`JobRequirement`,
		 * lib/job-requirements.ts), read once by the `extract_job_requirements`
		 * prompt and shared by every profile the job matched. Null until read;
		 * an empty list for a posting that states none. Each profile's misses
		 * against these are on `job_matches.requirement_misses`.
		 */
		requirements: jsonb().$type<JobRequirement[]>(),
		/**
		 * SHA-256 of the description the requirements were read from, so an
		 * edited posting is read again, as `description_compact_hash` does.
		 */
		requirements_hash: varchar({ length: 64 }),
		/**
		 * 'done' | 'failed'. Null means never read. `failed` stops a posting the
		 * model cannot read from being sent again on every match; a changed
		 * description is read again either way.
		 */
		requirements_status: varchar({ length: 50 })
	},
	(table) => [
		index('jobs_ai_chat_extraction_idx').on(table.ai_chat_extraction),
		index('jobs_date_posted_idx').on(
			table.date_posted.desc().nullsLast(),
			table.date_created.desc()
		),
		index('idx_jobs_uniqueness').using(
			'btree',
			table.title.asc().nullsLast(),
			table.job_poster.asc().nullsLast(),
			table.date_posted.asc().nullsLast()
		),
		index('jobs_source_url_idx').using('btree', table.source_url.asc().nullsLast()),
		foreignKey({
			columns: [table.ai_chat_extraction],
			foreignColumns: [ai_chats.id],
			name: 'jobs_ai_chat_extraction_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.job_platform_id],
			foreignColumns: [job_platforms.id],
			name: 'jobs_job_platform_foreign'
		}).onDelete('set null')
	]
);

/**
 * People who asked to be taken out of job postings, and what to look for so
 * that they stay out: one row per request.
 *
 * A posting can name a recruiter or a contact, who never signed up for
 * anything here and can ask for their details to be removed. Removing them
 * once does not hold: the next import and the nightly feed sweep read the
 * same posting again. So the request is kept as a short list of names,
 * addresses, numbers and whatever else points at the person, and every
 * posting is checked against it on its way in
 * ($lib/server/jobs/person-removal says how they are matched).
 *
 * The row holds the very details the person asked to have removed, because
 * nothing else can recognise them the next time they arrive. It is the only
 * place they are kept, it is read by the import and by one admin page, and
 * it goes when the person asks for that too. `note` says where the request
 * came from (a ticket number), and nothing more about the person.
 */
export const posting_removals = pgTable('posting_removals', {
	id: serial().primaryKey().notNull(),
	date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
		.defaultNow()
		.notNull(),
	// The admin who entered it. No foreign key: the row outlives the account.
	created_by: text(),
	names: jsonb().$type<string[]>().default([]).notNull(),
	emails: jsonb().$type<string[]>().default([]).notNull(),
	phones: jsonb().$type<string[]>().default([]).notNull(),
	// Anything else that points at them, as it is written: a profile link, a handle.
	texts: jsonb().$type<string[]>().default([]).notNull(),
	note: text(),
	// The last pass over what is stored, and how many postings it changed.
	last_applied_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	last_changed: integer()
});

export const job_statuses = pgTable(
	'job_statuses',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('new').notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		job_id: integer().notNull(),
		profile_id: integer().notNull()
	},
	(table) => [
		uniqueIndex('job_statuses_profile_job_key').using(
			'btree',
			table.profile_id.asc().nullsLast(),
			table.job_id.asc().nullsLast()
		),
		index('job_statuses_profile_status_idx').using(
			'btree',
			table.profile_id.asc().nullsLast(),
			table.status.asc().nullsLast()
		),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_statuses_job_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'job_statuses_profile_fkey'
		}).onDelete('cascade')
	]
);

export const job_match_history = pgTable(
	'job_match_history',
	{
		id: serial().primaryKey().notNull(),
		job_id: integer().notNull(),
		profile_id: integer().notNull(),
		score: integer().default(0).notNull(),
		skill_match_percentage: integer(),
		/** As `job_matches.skip_reason`, for this entry. */
		skip_reason: varchar({ length: 32 }).$type<SkipReason>(),
		match_summary: text(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		index('job_match_history_date_idx').using(
			'btree',
			table.job_id.asc().nullsLast(),
			table.date_created.desc().nullsFirst()
		),
		index('job_match_history_profile_job_idx').using(
			'btree',
			table.profile_id.asc().nullsLast(),
			table.job_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_match_history_job_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'job_match_history_profile_foreign'
		}).onDelete('cascade')
	]
);

export const job_importers = pgTable(
	'job_importers',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`),
		job_id: integer().notNull(),
		profile_id: integer().notNull(),
		/**
		 * How the job reached the profile: a search task's run (or a scrape), an
		 * applicant adding it by hand, or the nightly corpus pick
		 * (planning/CORPUS-MATCHING.md). The jobs list says "Found for you" for
		 * `corpus`, and the daily pick cap counts only those.
		 */
		source: varchar({ length: 16 }).$type<ImportSource>().default('task').notNull(),
		/**
		 * When the jobs list first showed the job to the profile. Set once, never
		 * moved: a re-ranker trained on behaviour needs what was shown and
		 * ignored, and that cannot be backfilled.
		 */
		shown_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * The upload that brought the job in, for jobs added several at once
		 * from one paste or file (`jobs/add-job-batch.ts`), so the whole upload
		 * can be undone in one go. Null for everything else.
		 */
		batch_id: uuid()
	},
	(table) => [
		index('job_importers_profile_job_idx').on(table.profile_id, table.job_id),
		index('job_importers_batch_idx')
			.on(table.batch_id)
			.where(sql`${table.batch_id} IS NOT NULL`),
		index('job_importers_profile_source_idx').on(
			table.profile_id,
			table.source,
			table.date_created
		),
		uniqueIndex('job_importers_job_profile_unique').using(
			'btree',
			table.job_id.asc().nullsLast(),
			table.profile_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'job_importers_job_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'job_importers_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * One company's board on an applicant tracking system (ATS): Greenhouse, Lever,
 * Ashby or Recruitee. Each exposes a public JSON endpoint per company (the one
 * its embeddable careers page reads), and one GET returns every open posting
 * with its full text. The worker sweeps live boards nightly into
 * `ats_postings`. Seeded from the open-jobs slug list (CC0, 2026-09-09) and
 * grown by boards users add; the sweep retires the ones that 404.
 *
 * `status`: `live` is fetched on every sweep; `gone` answered 404; `closed`
 * answers 429 instantly and permanently (a closed feed, not throttling: the
 * spike's Personio finding); `throttled` was rate-limited on the last sweep
 * and is retried next time. See planning/ATS-FEEDS.md.
 */
export const ats_boards = pgTable(
	'ats_boards',
	{
		id: serial().primaryKey().notNull(),
		/** `greenhouse` | `lever` | `ashby` | `recruitee` | `remoteok` |
		 *  `we-work-remotely` | `himalayas` | `jobicy`; the key into the provider registry in cloud's
		 *  `src/lib/server/ats/`, and for a job board its `job_platforms.key`. */
		provider: varchar({ length: 32 }).notNull(),
		/** The company's slug in the provider's URL scheme
		 *  (`boards.greenhouse.io/<slug>`, `<slug>.recruitee.com`). */
		slug: varchar({ length: 255 }).notNull(),
		company_name: varchar({ length: 255 }),
		status: varchar({ length: 16 }).default('live').notNull(),
		/** `seed` from the slug list, `user` when someone pasted a careers URL. */
		source: varchar({ length: 16 }).default('seed').notNull(),
		created_by_user_id: text(),
		posting_count: integer().default(0).notNull(),
		consecutive_failures: integer().default(0).notNull(),
		last_fetched_at: timestamp({ withTimezone: true, mode: 'date' }),
		last_ok_at: timestamp({ withTimezone: true, mode: 'date' }),
		last_error: text(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		uniqueIndex('ats_boards_provider_slug_unique').on(table.provider, table.slug),
		index('ats_boards_status_idx').on(table.status),
		foreignKey({
			columns: [table.created_by_user_id],
			foreignColumns: [users.id],
			name: 'ats_boards_created_by_user_fkey'
		}).onDelete('set null')
	]
);

/**
 * One open posting on an ATS board: the corpus the sweep maintains. This is
 * deliberately not `jobs`. A posting becomes a `jobs` row only when a feed
 * search task asks for it, through `upsertJob`, which links it to the asking
 * profile and triggers the match; `job_id` records that promotion. Keeping the
 * hundreds of thousands of postings nobody asked for out of `jobs` keeps the
 * matcher's own-imports scope and the per-job extraction cost intact.
 *
 * The typed columns use the search-filter vocabulary
 * (`src/lib/job-platforms/search-filters.ts`): `work_location` remote | hybrid
 * | onsite, `employment_type` permanent | contract | internship | temporary,
 * `hours_commitment` fulltime | parttime, `experience_level` entry | mid |
 * senior | lead | executive. Null where the provider has no such field.
 *
 * `first_seen_at` is our own clock, which a provider cannot re-stamp.
 * `closed_at` is set when a complete fetch of the board no longer lists the
 * posting. `raw` is the provider payload minus its text fields; the posting's
 * text lives in `content_text` once, as plain text. The HTML was stored too at
 * first and cost 2.1 GB of a 5.3 GB table for a copy nothing read (Phase 0).
 *
 * One row per opening, not per office: Greenhouse lists a posting once per
 * office under its own id (Sezzle: six rows per title, 12% of the first
 * sweep). The sweep merges copies with the same title and text within a
 * board; `external_id` is the smallest id of the group, `locations` holds
 * every office, `country_codes` every country, and `country_code` / `city`
 * the first one.
 */
export interface AtsLocation {
	text: string | null;
	city: string | null;
	country_code: string | null;
	/** The city's position in `places`, when the sweep could place it (`server/ats/coords.ts`). */
	lat?: number;
	lon?: number;
}

export const ats_postings = pgTable(
	'ats_postings',
	{
		id: serial().primaryKey().notNull(),
		board_id: integer().notNull(),
		/** The provider's stable id for the posting. */
		external_id: varchar({ length: 255 }).notNull(),
		title: varchar({ length: 512 }).notNull(),
		company_name: varchar({ length: 255 }),
		location_text: varchar({ length: 512 }),
		city: varchar({ length: 255 }),
		/** ISO 3166-1 alpha-2, upper case. */
		country_code: varchar({ length: 2 }),
		country_codes: text().array().default([]).notNull(),
		/** The countries of a region a location text names ("Remote - EMEA"),
		 *  kept apart from `country_codes` so an office and a fence stay apart:
		 *  the feed filter and stage 1 count it for remote and unstated postings
		 *  only (the owner, 2026-11-15; planning/STRUCTURED-LOCATIONS.md). */
		region_countries: text().array().default([]).notNull(),
		locations: jsonb().$type<AtsLocation[]>().default([]).notNull(),
		work_location: varchar({ length: 16 }),
		employment_type: varchar({ length: 32 }),
		hours_commitment: varchar({ length: 16 }),
		experience_level: varchar({ length: 16 }),
		hours_min: integer(),
		hours_max: integer(),
		salary_min: integer(),
		salary_max: integer(),
		salary_currency: varchar({ length: 8 }),
		salary_period: varchar({ length: 16 }),
		department: varchar({ length: 255 }),
		content_text: text().notNull(),
		apply_url: varchar({ length: 2048 }),
		source_url: varchar({ length: 2048 }).notNull(),
		published_at: timestamp({ withTimezone: true, mode: 'date' }),
		provider_updated_at: timestamp({ withTimezone: true, mode: 'date' }),
		first_seen_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
		last_seen_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
		closed_at: timestamp({ withTimezone: true, mode: 'date' }),
		raw: jsonb().notNull(),
		job_id: integer(),
		/** `simple` on both sides, here and in the query: the corpus is
		 *  multilingual and the terms people search are titles and technology
		 *  names, which stemming would only distort. */
		tsv: tsvector().generatedAlwaysAs(
			sql`to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("company_name", '') || ' ' || coalesce("content_text", ''))`
		)
	},
	(table) => [
		uniqueIndex('ats_postings_board_external_unique').on(table.board_id, table.external_id),
		index('ats_postings_tsv_idx').using('gin', table.tsv),
		index('ats_postings_published_at_idx').on(table.published_at),
		index('ats_postings_country_code_idx').on(table.country_code),
		index('ats_postings_country_codes_idx').using('gin', table.country_codes),
		index('ats_postings_region_countries_idx').using('gin', table.region_countries),
		index('ats_postings_closed_at_idx').on(table.closed_at),
		index('ats_postings_job_id_idx').on(table.job_id),
		foreignKey({
			columns: [table.board_id],
			foreignColumns: [ats_boards.id],
			name: 'ats_postings_board_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'ats_postings_job_id_fkey'
		}).onDelete('set null')
	]
);

/**
 * The gazetteer a user picks a place from (planning/STRUCTURED-LOCATIONS.md):
 * GeoNames cities over 5,000 people, first-level divisions and countries, plus
 * our own regions (`src/lib/data/regions.ts`). Loaded by
 * `scripts/load-places.ts`, never written by the app. A GeoNames row keeps its
 * geonameid as `id`, so a reload keeps every id; a region has a fixed negative
 * one. A user's pick is stored whole (`Place` in `src/lib/data/places.ts`), so
 * nothing reads this table back except the search.
 */
export const places = pgTable(
	'places',
	{
		id: integer().primaryKey().notNull(),
		/** `city` | `admin` | `country` | `region`, or `town`: a smaller place
		 *  loaded only to place postings, with an empty `tsv` so no search finds it. */
		kind: varchar({ length: 16 }).notNull(),
		name: varchar({ length: 200 }).notNull(),
		/** "Haarlem, North Holland, Netherlands", as shown and printed. */
		label: varchar({ length: 400 }).notNull(),
		/** Null for a region. */
		country_code: varchar({ length: 2 }),
		/** GeoNames admin1 code ("07"), for a city or an admin area. */
		admin1: varchar({ length: 20 }),
		/** The country codes a pick stands for: the own one, or a region's members. */
		countries: text().array().notNull(),
		lat: doublePrecision(),
		lon: doublePrecision(),
		/** A city's own; an admin area's is its cities' sum, a region's its countries'. */
		population: bigint({ mode: 'number' }).default(0).notNull(),
		/** Every name the place answers to, folded by `foldPlaceName`, the own name first. */
		names: text().array().notNull(),
		/** `to_tsvector('simple', …)` over `names`, written by the loader:
		 *  `array_to_string` is not immutable, so it cannot be a generated column. */
		tsv: tsvector().notNull()
	},
	(table) => [
		index('places_tsv_idx').using('gin', table.tsv),
		index('places_country_code_idx').on(table.country_code)
	]
);

export type MatchConfig = typeof match_config.$inferSelect;

export type JobMatches = typeof job_matches.$inferSelect;

export type JobResources = typeof job_resources.$inferSelect;

export type Jobs = typeof jobs.$inferSelect;

export type JobStatuses = typeof job_statuses.$inferSelect;

export type JobMatchHistory = typeof job_match_history.$inferSelect;

export type JobImporters = typeof job_importers.$inferSelect;

export type AtsBoards = typeof ats_boards.$inferSelect;

export type AtsPostings = typeof ats_postings.$inferSelect;

export type Places = typeof places.$inferSelect;
