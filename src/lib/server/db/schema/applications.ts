/**
 * Applications, their people, records, letters and questions.
 */
import {
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { InterviewRound } from '../../../application-status';
import { files, media_renditions } from './files';
import { jobs } from './jobs';
import { profiles } from './profile';
import { ai_chats } from './assistant';
import { users } from './accounts';

export const applications = pgTable(
	'applications',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		job_id: integer(),
		profile_id: integer().notNull(),
		/**
		 * The channel the application went through, in the applicant's or the
		 * assistant's words: a job board's own apply button, the employer's site, a
		 * recruiter. Free text, written by `edit_application_details`.
		 *
		 * Not the document that was sent, in spite of the `cv_` in the name. The
		 * Resume tab stored "resume" or "cv" here from 2026-08 until that moved to
		 * `cv_type_sent`: two writers with two meanings in one column, so a channel
		 * read as "the plain resume was sent" and a recorded document read as a
		 * channel called "resume".
		 */
		cv_sent_through: varchar({ length: 255 }),
		cv_file_sent_id: uuid(),
		application_sent_date: date(),
		discontinued_reason: varchar({ length: 255 }),
		discontinued_note: text(),
		application_seen_date: date(),
		salary_expectation: numeric({ precision: 10, scale: 2 }),
		salary_currency: varchar({ length: 255 }).default('EUR'),
		salary_period: varchar({ length: 255 }),
		/**
		 * The stage within `applying`, `negotiating` or `accepted`, from
		 * `stepsByStatus`; under `accepted` it is the job's own (Contract signed,
		 * Started, Ended). Null in `interviewing`, whose position is the round it has
		 * reached, and after the other endings.
		 */
		status_step: varchar({ length: 255 }),
		/**
		 * The interview process so far, one entry per round, in order. See
		 * `InterviewRound` in `#lib/application-status.ts`.
		 *
		 * There is no next-action column beside it any more. `status_action` held
		 * either the default for its stage or interview dates moved along by hand
		 * (Need to schedule, Scheduled, Awaiting result), and both are worked out
		 * now: `nextStep` reads the stage and the rounds' dates, and so moves an
		 * interview to "awaiting result" the day after it without anyone touching
		 * it. See planning/INTERVIEW-ROUNDS.md.
		 *
		 * A list on the row rather than a child table because it is always written
		 * whole and together with the status, by one writer that also appends the
		 * timeline row (`server/applications/status.ts`), and the assistant undoes a
		 * move by putting a before-image of the row back. Kept when the application
		 * moves on, so a closed one still says how far it got; cleared when it goes
		 * back to applying.
		 */
		interview_rounds: jsonb().$type<InterviewRound[]>().default([]).notNull(),
		/**
		 * The day this application returns to the active lists, or null if it was
		 * never paused.
		 *
		 * Deliberately NOT a `status`. A status is a position in the pipeline and
		 * moving it can clear the stage, so pausing through the status column would
		 * throw away what is needed to resume and then need a `previous_status` to
		 * put it back. Pausing is orthogonal to where the employer has got to, so it
		 * is stored orthogonally.
		 *
		 * A date rather than a flag because a paused application with nothing to
		 * bring it back is a discontinued one, and there is already a status for
		 * that. The lists filter on `snoozed_until > today`, which means an elapsed
		 * snooze resurfaces on its own — no job to run, nothing to clear. The
		 * elapsed value stays in the column as a true record that this was paused.
		 *
		 * No index: this is only ever read alongside `profile_id`, and a profile's
		 * applications number in the tens.
		 */
		snoozed_until: date(),
		/** One line on why, shown beside the badge. Optional. */
		snooze_reason: varchar({ length: 255 }),
		/**
		 * Which document was recorded as sent: "resume" or "cv", or null while
		 * nothing is recorded. It is what says a record exists at all, because
		 * `cv_version_sent` is null for the plain document as well.
		 */
		cv_type_sent: varchar({ length: 16 }),
		cv_version_sent: varchar({ length: 255 }),
		/**
		 * Which presentation template and which language the document went out in.
		 *
		 * Part of the record, not a viewing preference. A version says WHAT the
		 * document contains; these two say what it looked like and what language it
		 * was written in, and a Dutch employer sent the Dutch CV in the branded
		 * template was sent a different artifact than the same version in Standard
		 * English. The profile library treats both as a lens that dies with the
		 * visit, which is right for browsing and wrong for a record.
		 *
		 * Stored in the same shape as `profile_exports.template`/`.locale`: null
		 * means the built-in template / the base English, so the two line up at
		 * retrieval time without a mapping layer.
		 */
		cv_template_sent: varchar({ length: 255 }),
		cv_locale_sent: varchar({ length: 16 }),
		/**
		 * The employer reads this application without the applicant's name: an
		 * anonymous procedure, common in Dutch public-sector hiring.
		 *
		 * A fact about the employer's procedure, so it lives here rather than only
		 * on a document. The documents read it as the `anonymous` toggle on this
		 * application's own tailored version ($lib/resume-anonymity.ts), which the
		 * switch writes along with this column and a new tailored version starts
		 * with. Kept here as well because that version can be discarded and made
		 * again, and the second one must not quietly print the name; and because
		 * what is written for the application (a letter, an answer) has to know too.
		 */
		anonymous: boolean().default(false).notNull(),
		/**
		 * A digest of everything recorded on this application, for the
		 * cross-application comparison spine. The spine can afford one line per
		 * application, not their histories — this is what makes that line say
		 * something rather than only count things.
		 *
		 * Regenerated FROM SOURCE, never revised incrementally: "old summary + a new
		 * entry -> revised summary" compounds errors and squeezes out early detail
		 * over time. For a handful of entries a clean pass is cheap and correct.
		 */
		context_summary: text(),
		/**
		 * `v<n>:` + sha256 over the entries the summary was built from. Gates
		 * regeneration, so an edit that does not change what the summary depends on
		 * costs nothing — and the version makes "what we extract changed" stale the
		 * same way "the entries changed" does. See SUMMARY_CONTRACT_VERSION.
		 *
		 * Text, not varchar(64). Sixty-four is exactly a bare sha256 in hex, so the
		 * first thing the version prefix did was fail every update with a value too
		 * long — the summariser's own catch swallowed it and four applications
		 * silently kept their old summaries. A fingerprint that carries a tag has no
		 * natural width; giving it one buys nothing and costs that.
		 */
		context_summary_hash: text(),
		context_summary_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * Offer terms as structured data rather than prose.
		 *
		 * Extracted by the same pass as the summary. The point is that comparing two
		 * offers stops being re-extraction from two prose blobs at answer time, with
		 * no consistency guarantee, on the single highest-stakes question in the
		 * product. It also surfaces `respond_by`, which is urgent, actionable and
		 * completely invisible today.
		 */
		offer_terms: jsonb().$type<{
			base: number | null;
			bonus: string | null;
			equity: string | null;
			currency: string | null;
			period: string | null;
			start_date: string | null;
			respond_by: string | null;
			notes: string | null;
		} | null>(),
		/**
		 * Things this application picked up along the way that the summary cannot
		 * carry: a mandatory office day nobody put in the ad, a band named before any
		 * offer, a promise to send a take-home on Monday.
		 *
		 * Written by the same pass as the summary and, like it, REGENERATED FROM
		 * SOURCE rather than appended to. A negotiation contradicts itself by design,
		 * so a list that accumulated would hold every superseded figure with no way
		 * to say which is current. See $lib/application-details.ts for the shape and
		 * the reasoning; the type is inlined here because drizzle-kit runs outside
		 * Vite and cannot resolve `#lib`.
		 */
		context_details: jsonb()
			.$type<
				Array<{
					category: string;
					label: string;
					value: string;
					record_id: number | null;
				}>
			>()
			.default([])
			.notNull()
	},
	(table) => [
		index('applications_cv_file_sent_idx').on(table.cv_file_sent_id),
		index('applications_profile_status_updated_idx').on(
			table.profile_id,
			table.status,
			table.date_updated.desc()
		),
		foreignKey({
			columns: [table.cv_file_sent_id],
			foreignColumns: [files.id],
			name: 'applications_cv_file_sent_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.job_id],
			foreignColumns: [jobs.id],
			name: 'applications_job_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'applications_profile_foreign'
			// Cascade so deleting a profile (e.g. via a user delete) reaps its
			// applications instead of blocking the delete on this restrict FK.
		}).onDelete('cascade')
	]
);

export const application_letters = pgTable(
	'application_letters',
	{
		id: serial().primaryKey().notNull(),
		/**
		 * Where the applicant dragged this letter among the application's texts.
		 *
		 * One number space with `application_questions.sort`, because the texts
		 * page lists both as one list. Null until they reorder, and the list is in
		 * date order; see $lib/texts/text-order.ts.
		 */
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		application_id: integer().notNull(),
		letter_type: varchar({ length: 255 }).default('cover_letter').notNull(),
		/**
		 * What this letter is called, where the type is not enough.
		 *
		 * Null for every letter written before this column and for every one the
		 * applicant never named, and the lists fall back to the type's label there.
		 * It exists because the type was the only name a letter had, so a second
		 * interview cheat sheet on the same application was a second row reading
		 * "Interview cheat sheet" — indistinguishable in a list, which is why the
		 * create refused to make one.
		 */
		title: varchar({ length: 255 }),
		/** What the letter says: kept by its versions' marks, see $lib/texts/text-marks.ts. */
		content: text(),
		ai_chat_id: integer(),
		ai_chat_response: text(),
		/**
		 * The Activity entry an email answers, for a letter of type `email`.
		 *
		 * Handed to the model whole, as the message to reply to, because "answer
		 * every question in it" needs to know which message: the records hold every
		 * message on the application, and the newest one is often the applicant's
		 * own. Null when the email starts a thread, and when the entry is deleted.
		 */
		reply_to_record_id: integer(),
		/**
		 * The Activity entry written when the applicant marked this email sent.
		 *
		 * What was sent belongs in the application's history, where the summary,
		 * the cheat sheets and the next email read it back. Kept here so the
		 * editor can link to it and a second click does not log a second entry.
		 * Null until sent, and again if that entry is deleted.
		 */
		sent_record_id: integer()
	},
	(table) => [
		index('application_letters_ai_chat_id_idx').on(table.ai_chat_id),
		index('application_letters_reply_to_record_idx').on(table.reply_to_record_id),
		index('application_letters_sent_record_idx').on(table.sent_record_id),
		foreignKey({
			columns: [table.reply_to_record_id],
			foreignColumns: [application_records.id],
			name: 'application_letters_reply_to_record_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.sent_record_id],
			foreignColumns: [application_records.id],
			name: 'application_letters_sent_record_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'application_letters_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'application_letters_application_foreign'
		}).onDelete('cascade')
	]
);

export const application_questions = pgTable(
	'application_questions',
	{
		id: serial().primaryKey().notNull(),
		/** Shares a number space with `application_letters.sort`; see there. */
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		application_id: integer().notNull(),
		question: text().notNull(),
		/** Kept by its versions' marks, see $lib/texts/text-marks.ts. */
		answer: text(),
		ai_chat_id: integer(),
		ai_chat_response: text()
	},
	(table) => [
		index('application_questions_ai_chat_id_idx').on(table.ai_chat_id),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'application_questions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'application_questions_application_foreign'
		}).onDelete('cascade')
	]
);

export const application_status_log = pgTable(
	'application_status_log',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		application: integer().notNull(),
		from_status: varchar({ length: 255 }),
		to_status: varchar({ length: 255 }).notNull(),
		description: text(),
		/** The stage as it read then: "Applied", "Round 2 · Technical". */
		step: varchar({ length: 255 }),
		/**
		 * The next action as it was picked, on rows from before interview rounds
		 * replaced it (see `applications.interview_rounds`). Nothing writes it
		 * now; it stays because these rows are a record of what was said at the
		 * time, and the timeline still shows it on them.
		 */
		action: varchar({ length: 255 }),
		/**
		 * On those older rows, the date that action was due or booked. On newer
		 * ones, the day the latest round was booked for when the row was written,
		 * which is how a reschedule shows up as its own row.
		 */
		action_date: date()
	},
	(table) => [
		foreignKey({
			columns: [table.application],
			foreignColumns: [applications.id],
			name: 'application_status_log_application_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Long-form written record of what actually happened during an application:
 * correspondence, interview recaps and transcripts, recruiter feedback,
 * assessment briefs, offers and contracts, company research, loose notes.
 *
 * This used to be text-only, with uploaded files living separately in
 * `applications_files` — "deliberately text so the content is usable as AI
 * context". That reasoning expired when `extracted_text` shipped: files ARE
 * text now, and the split only ever sorted artefacts by whether their source
 * happened to have a download button (an email exports cleanly and became a
 * document; the same conversation on LinkedIn had to be pasted and became a
 * record). One entity, two input methods — see planning/APPLICATION-ACTIVITY.md.
 *
 * `content` is the single text field either way: typed by the user, or filled
 * by extraction from `file_id`. Once extracted it stays user-editable and may
 * diverge from the file, which is deliberate (fix bad OCR, trim a quoted reply
 * chain) — the file is provenance, not the source of truth.
 *
 * `status_log` optionally ties a record to the timeline event it belongs to,
 * so a "Technical interview" entry and its debrief stay one thing rather than
 * drifting apart in two lists. It is decorative rather than structural: `step`
 * carries the stage label and is defaulted from the application's current
 * status, so every record has a stage whether or not this FK is set.
 */
export const application_records = pgTable(
	'application_records',
	{
		id: serial().primaryKey().notNull(),
		application_id: integer().notNull(),
		record_type: varchar({ length: 50 }).default('interview_recap').notNull(),
		title: varchar({ length: 255 }).notNull(),
		content: text(),
		/** When the interview/email/event happened — distinct from date_created. */
		event_date: date(),
		/** Stage label, from `stepsByStatus` in $lib/application-status. */
		step: varchar({ length: 255 }),
		status_log: integer(),
		sort: integer(),
		/** The uploaded file this record came from, if any. Null for typed entries. */
		file_id: uuid(),
		/**
		 * Extraction lifecycle for `file_id`. Four states, and the fourth matters:
		 * "none" is a typed record with no file, distinct from "pending" (has a file,
		 * never extracted). Without it every pasted note reads as an extraction
		 * backlog. "extracted" and "skipped" are terminal — file_id is immutable, so
		 * a re-upload is a new row and a skip is never retried.
		 */
		extraction_status: varchar({ length: 32 }).default('none').notNull(),
		extraction_error: text(),
		date_extracted: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * People involved: `[{ name, role }]`, role from `contactRoles`. A contact is
		 * not an attribute of one record but an entity recurring across them — the
		 * same interviewer appears in a recap, a transcript and three messages — so
		 * this is the read-time grouping key, and the promotion path when a person
		 * needs an identity is a table (see $lib/application-records.ts).
		 */
		contacts: jsonb().$type<Array<{ name: string; role: string | null }>>().default([]).notNull(),
		/**
		 * Raw provenance kept because discarding it is lossy: email headers,
		 * message-ids, file metadata. NEVER queried and never the basis of a feature
		 * — typed columns for what features consume, this for the rest, nothing in
		 * between. A general-purpose metadata bag would be write-flexible and
		 * read-useless: nothing can consume a key it does not know exists.
		 */
		source_meta: jsonb(),
		/**
		 * When the derivation pass last analysed `content` to fill title / type /
		 * event_date / contacts. NULL means never analysed — and that distinction is
		 * load-bearing, not cosmetic: aggregates like "no employer contact yet on
		 * this application" read `contacts` being empty, which without this column
		 * conflates *nobody was involved* with *nobody has looked yet*. Same
		 * empty-vs-never-looked trap as generation-context.ts's emptyNote/droppedNote.
		 *
		 * Re-derivation triggers on `date_updated > derived_at`, so edited content
		 * gets fresh metadata and untouched content never pays for a second LLM call.
		 */
		derived_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * What this entry says, read once from the whole of it: a line on what it is
		 * and the facts it holds. Written by ai-chat/entry-digest.ts for entries too
		 * long to hand the summariser whole, and read by the summariser in their
		 * place.
		 *
		 * The summariser used to read the raw text of every entry, oldest first, and
		 * stop at 40,000 characters. An application that grew past that was
		 * summarised from its opening weeks: one with 379,000 characters over 40
		 * entries was read to its seventh, and its overview said no contract had
		 * been sent three days after the contract was filed. Reading each entry once,
		 * when it is written, is what lets the application's pass see all of them.
		 *
		 * A projection of `content`, like the application's own details: rewritten
		 * whole when the text changes, never edited. The type is inlined because
		 * drizzle-kit runs outside Vite and cannot resolve `#lib`; see
		 * $lib/application-details.ts for the fact shape.
		 */
		digest: jsonb().$type<{
			gist: string;
			facts: Array<{ category: string; label: string; value: string }>;
		} | null>(),
		/**
		 * `v<n>:` + sha256 over what the digest was written from. The same gate as
		 * `applications.context_summary_hash`: an edit that leaves the text alone
		 * costs nothing, and a new contract version makes every digest stale.
		 */
		digest_hash: text(),
		digest_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('application_records_application_idx').on(table.application_id),
		index('application_records_status_log_idx').on(table.status_log),
		index('application_records_file_idx').on(table.file_id),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'application_records_file_foreign'
			// Losing the blob shouldn't delete the record written about it — the
			// extracted text in `content` is the part that carries the value.
		}).onDelete('set null'),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'application_records_application_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.status_log],
			foreignColumns: [application_status_log.id],
			name: 'application_records_status_log_foreign'
			// Losing the timeline entry shouldn't shred the debrief written about it.
		}).onDelete('set null')
	]
);

/**
 * The people an applicant deals with in their applications: a recruiter, a
 * hiring manager, an interviewer, a founder they looked up. The applicant
 * enters them (or asks the assistant to), with the ways to reach them.
 *
 * A person belongs to the profile and is linked to applications through
 * `application_people`, so a recruiter who brings three roles is one row with
 * three links, and their address is written once. Their role is on the link:
 * the same person can be the recruiter on one application and a referral on
 * another.
 *
 * Not `contacts`: that table is the user-to-user connections for sharing a
 * device. And not the names on timeline entries (`application_records.contacts`),
 * which a model reads out of each entry's text and which stay as they are; the
 * Activity tab matches those to these by name (sjs-ops
 * planning/APPLICATION-PEOPLE.md).
 *
 * These are other people's details, kept by the applicant. A person goes when
 * the last application they are on is deleted or they are taken off it
 * (`pruneUnlinkedPeople` in $lib/server/applications/people.ts), and with the
 * profile. They travel in the account export with the applications they are on.
 */
export const people = pgTable(
	'people',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		name: varchar({ length: 200 }).notNull(),
		// Where they work, as the applicant writes it: a company or an agency.
		organisation: varchar({ length: 200 }),
		job_title: varchar({ length: 200 }),
		email: varchar({ length: 320 }),
		phone: varchar({ length: 50 }),
		// Web addresses: a LinkedIn profile, a personal site, any other.
		links: jsonb().$type<string[]>().default([]).notNull(),
		note: text(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('people_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'people_profile_foreign'
		}).onDelete('cascade')
	]
);

/** A person on an application, and what they are on it (`contactRoles`). */
export const application_people = pgTable(
	'application_people',
	{
		id: serial().primaryKey().notNull(),
		application_id: integer().notNull(),
		person_id: integer().notNull(),
		// From `contactRoles` in $lib/application-records.ts, or null for not said.
		role: varchar({ length: 32 }),
		sort: integer().default(0).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		uniqueIndex('application_people_application_person_key').on(
			table.application_id,
			table.person_id
		),
		index('application_people_person_idx').on(table.person_id),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'application_people_application_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.person_id],
			foreignColumns: [people.id],
			name: 'application_people_person_foreign'
		}).onDelete('cascade')
	]
);

export const letter_versions = pgTable(
	'letter_versions',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		letter: integer().notNull(),
		content: text(),
		source: varchar({ length: 255 }).notNull(),
		ai_chat: integer(),
		ai_feedback: text(),
		user_request: text(),
		/** The version the applicant is satisfied with, one per text. */
		final: boolean().default(false).notNull(),
		/** It was final until the applicant wrote or used a later one, which is a draft again. */
		was_final: boolean().default(false).notNull(),
		/** The day this version went out. Kept when a later one is written. */
		sent_on: date(),
		/**
		 * An AI or a connected app wrote it when the text already said something, and
		 * the applicant has not used it. A mark counts for more ($lib/texts/text-marks.ts).
		 */
		waiting: boolean().default(false).notNull(),
		/**
		 * An AI or a connected app wrote it, and the applicant has not used or marked
		 * it, nor chosen another version over it. Unlike `waiting` it is also true of
		 * a first draft that an empty text took at once.
		 */
		undecided: boolean().default(false).notNull()
	},
	(table) => [
		uniqueIndex('letter_versions_one_final')
			.on(table.letter)
			.where(sql`${table.final}`),
		index('letter_versions_ai_chat_idx').on(table.ai_chat),
		foreignKey({
			columns: [table.ai_chat],
			foreignColumns: [ai_chats.id],
			name: 'letter_versions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.letter],
			foreignColumns: [application_letters.id],
			name: 'letter_versions_letter_foreign'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const question_versions = pgTable(
	'question_versions',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		question: integer().notNull(),
		content: text(),
		source: varchar({ length: 255 }).notNull(),
		ai_chat: integer(),
		ai_feedback: text(),
		user_request: text(),
		/** The version the applicant is satisfied with, one per text. */
		final: boolean().default(false).notNull(),
		/** It was final until the applicant wrote or used a later one, which is a draft again. */
		was_final: boolean().default(false).notNull(),
		/** The day this version went out. Kept when a later one is written. */
		sent_on: date(),
		/**
		 * An AI or a connected app wrote it when the text already said something, and
		 * the applicant has not used it. A mark counts for more ($lib/texts/text-marks.ts).
		 */
		waiting: boolean().default(false).notNull(),
		/**
		 * An AI or a connected app wrote it, and the applicant has not used or marked
		 * it, nor chosen another version over it. Unlike `waiting` it is also true of
		 * a first draft that an empty text took at once.
		 */
		undecided: boolean().default(false).notNull()
	},
	(table) => [
		uniqueIndex('question_versions_one_final')
			.on(table.question)
			.where(sql`${table.final}`),
		index('question_versions_ai_chat_idx').on(table.ai_chat),
		foreignKey({
			columns: [table.ai_chat],
			foreignColumns: [ai_chats.id],
			name: 'question_versions_ai_chat_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.question],
			foreignColumns: [application_questions.id],
			name: 'question_versions_question_foreign'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const contacts = pgTable(
	'contacts',
	{
		id: serial().primaryKey().notNull(),
		requester_id: text().notNull(),
		/**
		 * The account the request is for. Null while the address has no account:
		 * a request is stored and shown as pending either way, so that sending
		 * one does not tell whether an address belongs to a user
		 * (lib/server/contacts.ts). Filled in when that address signs up.
		 */
		recipient_id: text(),
		/** The address the sender typed, lowercased. Null on rows from before 2026-12-18. */
		recipient_email: varchar({ length: 320 }),
		status: varchar({ length: 20 }).default('pending').notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('contacts_pair_unique').using(
			'btree',
			table.requester_id.asc().nullsLast(),
			table.recipient_id.asc().nullsLast()
		),
		index('idx_contacts_recipient').using('btree', table.recipient_id.asc().nullsLast()),
		// One open request per sender and address that has no account yet.
		uniqueIndex('contacts_requester_email_unique')
			.using('btree', table.requester_id.asc().nullsLast(), table.recipient_email.asc().nullsLast())
			.where(sql`recipient_id IS NULL`),
		// Finds the requests waiting for an address when it signs up.
		index('idx_contacts_recipient_email')
			.using('btree', table.recipient_email.asc().nullsLast())
			.where(sql`recipient_id IS NULL`),
		check('contacts_has_recipient', sql`recipient_id IS NOT NULL OR recipient_email IS NOT NULL`),
		foreignKey({
			columns: [table.recipient_id],
			foreignColumns: [users.id],
			name: 'contacts_recipient_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.requester_id],
			foreignColumns: [users.id],
			name: 'contacts_requester_id_fkey'
		}).onDelete('cascade')
	]
);

/**
 * Which picture went up on a platform, and when.
 *
 * Platforms are applications in SJS on purpose (signing up is applying), so
 * this hangs off an application. The newest row per preset is what that
 * platform shows; when its rendition's item has since been replaced, the media
 * page lists the application as still showing the old version.
 */
export const application_media = pgTable(
	'application_media',
	{
		id: serial().primaryKey().notNull(),
		application_id: integer().notNull(),
		rendition_id: uuid().notNull(),
		date_uploaded: date().notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('application_media_application_idx').on(table.application_id),
		index('application_media_rendition_idx').on(table.rendition_id),
		foreignKey({
			columns: [table.application_id],
			foreignColumns: [applications.id],
			name: 'application_media_application_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.rendition_id],
			foreignColumns: [media_renditions.id],
			name: 'application_media_rendition_foreign'
		}).onDelete('cascade')
	]
);

export type Applications = typeof applications.$inferSelect;

export type ApplicationLetters = typeof application_letters.$inferSelect;

export type ApplicationQuestions = typeof application_questions.$inferSelect;

export type ApplicationStatusLog = typeof application_status_log.$inferSelect;

export type ApplicationRecords = typeof application_records.$inferSelect;

export type LetterVersions = typeof letter_versions.$inferSelect;

export type QuestionVersions = typeof question_versions.$inferSelect;

export type Contacts = typeof contacts.$inferSelect;
