import {
	type AnyPgColumn,
	bigint,
	boolean,
	check,
	customType,
	date,
	doublePrecision,
	foreignKey,
	index,
	integer,
	json,
	jsonb,
	numeric,
	pgEnum,
	pgSequence,
	pgTable,
	primaryKey,
	type PgTableExtraConfigValue,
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
import type { InterviewRound } from '../../application-status';
import type { SkipReason } from '../../match-recommendation';
import type { SalaryMode } from '../../salary/settings';
import type { SafeZone } from '../../media-library';
import type { Place, PreferredPlace } from '../../data/places';
import type { JobRequirement, RequirementMiss } from '../../job-requirements';

/** `job_importers.source`: how a job reached a profile. */
export type ImportSource = 'task' | 'manual' | 'corpus';

export const Role = pgEnum('Role', ['USER', 'ADMIN', 'SUPER_ADMIN']);

export const ai_chats_id_seq = pgSequence('ai_chats_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const ai_chats_id_seq1 = pgSequence('ai_chats_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const ai_chats_id_seq2 = pgSequence('ai_chats_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const ai_chats_id_seq3 = pgSequence('ai_chats_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_activity_log_id_seq = pgSequence('application_activity_log_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_activity_log_id_seq1 = pgSequence('application_activity_log_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_activity_log_id_seq2 = pgSequence('application_activity_log_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_activity_log_id_seq3 = pgSequence('application_activity_log_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_letters_id_seq = pgSequence('application_letters_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_letters_id_seq1 = pgSequence('application_letters_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_letters_id_seq2 = pgSequence('application_letters_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_letters_id_seq3 = pgSequence('application_letters_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_questions_id_seq = pgSequence('application_questions_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_questions_id_seq1 = pgSequence('application_questions_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_questions_id_seq2 = pgSequence('application_questions_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_questions_id_seq3 = pgSequence('application_questions_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const application_questions_id_seq4 = pgSequence('application_questions_id_seq4', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_files_id_seq = pgSequence('applications_files_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_files_id_seq1 = pgSequence('applications_files_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_files_id_seq2 = pgSequence('applications_files_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_files_id_seq3 = pgSequence('applications_files_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_id_seq = pgSequence('applications_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_id_seq1 = pgSequence('applications_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_id_seq2 = pgSequence('applications_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const applications_id_seq3 = pgSequence('applications_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const cheat_sheets_id_seq = pgSequence('cheat_sheets_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const config_id_seq = pgSequence('config_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const config_id_seq1 = pgSequence('config_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const config_id_seq2 = pgSequence('config_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const config_id_seq3 = pgSequence('config_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const dev_methodologies_id_seq = pgSequence('dev_methodologies_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_matches_id_seq = pgSequence('job_matches_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_matches_id_seq1 = pgSequence('job_matches_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_matches_id_seq2 = pgSequence('job_matches_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_matches_id_seq3 = pgSequence('job_matches_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_resources_id_seq = pgSequence('job_resources_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_resources_id_seq1 = pgSequence('job_resources_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_resources_id_seq2 = pgSequence('job_resources_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const job_resources_id_seq3 = pgSequence('job_resources_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
/**
 * `highlights.id` defaults to `nextval('highlights_id_seq')`, and this is the
 * declaration that says the sequence exists.
 *
 * It was the ONE sequence referenced by a default and never declared — which is
 * how a from-scratch build died on `CREATE TABLE "highlights"` referring to a
 * sequence nothing had created. Likely collateral from working around
 * `drizzle-kit push` wanting to `DROP SEQUENCE highlights_id_seq`: push wants
 * to drop what the schema does not claim, so removing the declaration silenced
 * push and left the schema unable to describe itself.
 */
export const highlights_id_seq = pgSequence('highlights_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const jobs_id_seq = pgSequence('jobs_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const jobs_id_seq1 = pgSequence('jobs_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const jobs_id_seq2 = pgSequence('jobs_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const jobs_id_seq3 = pgSequence('jobs_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const languages_id_seq = pgSequence('languages_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_exports_id_seq = pgSequence('profile_exports_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_exports_id_seq1 = pgSequence('profile_exports_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_exports_id_seq2 = pgSequence('profile_exports_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_exports_id_seq3 = pgSequence('profile_exports_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_tokens_id_seq = pgSequence('profile_tokens_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_tokens_id_seq1 = pgSequence('profile_tokens_id_seq1', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_tokens_id_seq2 = pgSequence('profile_tokens_id_seq2', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const profile_tokens_id_seq3 = pgSequence('profile_tokens_id_seq3', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const project_stories_id_seq = pgSequence('project_stories_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const side_project_achievements_id_seq = pgSequence('side_project_achievements_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const soft_skills_id_seq = pgSequence('soft_skills_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const tech_skill_categories_id_seq = pgSequence('tech_skill_categories_id_seq', {
	startWith: '1',
	increment: '1',
	minValue: '1',
	maxValue: '2147483647',
	cache: '1',
	cycle: false
});
export const work_experience_achievements_id_seq = pgSequence(
	'work_experience_achievements_id_seq',
	{
		startWith: '1',
		increment: '1',
		minValue: '1',
		maxValue: '2147483647',
		cache: '1',
		cycle: false
	}
);
export const work_experience_technologies_id_seq = pgSequence(
	'work_experience_technologies_id_seq',
	{
		startWith: '1',
		increment: '1',
		minValue: '1',
		maxValue: '2147483647',
		cache: '1',
		cycle: false
	}
);

export const ai_prompts = pgTable(
	'ai_prompts',
	{
		id: uuid().primaryKey().notNull(),
		sort: integer(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		status: varchar({ length: 255 }).default('draft'),
		description: text(),
		system_prompt: text(),
		messages: json()
	},
	(table) => [
		index().using('btree', table.name.asc().nullsLast()),
		uniqueIndex('ai_prompts_name_unique').using('btree', table.name.asc().nullsLast())
	]
);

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

export const config = pgTable(
	'config',
	{
		id: serial().primaryKey().notNull(),
		default_profile: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.default_profile],
			foreignColumns: [profiles.id],
			name: 'config_default_profile_foreign'
		}).onDelete('set null')
	]
);

// Singleton (id = 1) holding the latest currency exchange rates, refreshed by
// the worker's FX job. This row is the single source of truth for salary
// currency conversion; when it's absent, comparisons degrade to "unknown"
// rather than guessing. See cloud/src/worker.ts refreshFxRates().
export const fx_rates = pgTable('fx_rates', {
	id: integer().primaryKey().notNull(),
	base: varchar({ length: 10 }).default('EUR').notNull(),
	rates: jsonb().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'date' }).notNull()
});

// Cached embeddings for the bounded skill vocabulary, read only by the scripts
// that build the skill graph (job/skill-embeddings.ts), not by the app.
// Keyed by the normalized skill string (output of normalizeSkill) so casing /
// separator variants share one row. Vector stored as jsonb (number[]) — the
// vocab is small enough to load into memory and cosine-compare in JS, so no
// pgvector dependency here. `model` lets us invalidate when the embedding model
// changes (different models produce incomparable vectors).
export const skill_embeddings = pgTable('skill_embeddings', {
	skill: varchar({ length: 255 }).primaryKey().notNull(),
	label: varchar({ length: 255 }).notNull(),
	embedding: jsonb().notNull(),
	model: varchar({ length: 100 }).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'date' })
		.default(sql`now()`)
		.notNull()
});

/**
 * The shared skill vocabulary — one row per concept, not per profile.
 *
 * "React" is one node for everyone. A vocabulary is not personal data and
 * duplicating it per profile buys nothing, so this sits on the shared side of
 * the line planning/KNOWLEDGE-GRAPH.md § Scope draws. Per-profile `tech_skills`
 * rows keep their own identity and point here through `concept_id`.
 *
 * See planning/SKILL-ONTOLOGY.md.
 */
export const skill_concepts = pgTable(
	'skill_concepts',
	{
		id: serial().primaryKey().notNull(),
		/** Lowercased, normalized via normalizeSkill — the lookup key. */
		slug: varchar({ length: 255 }).notNull(),
		/** How it should be written when shown to someone: "PostgreSQL", not "postgresql". */
		label: varchar({ length: 255 }).notNull(),
		/**
		 * From which career level the skill is taken for granted in `assumed_for`,
		 * so a resume needs no line proving it: `junior`, `medior` or `senior`.
		 * Null is never, which is what every skill was until a review gave it a
		 * level (planning/SKILL-ONTOLOGY.md § Assumed levels).
		 */
		assumed_from: varchar({ length: 8 }),
		/**
		 * The line of work it is taken for granted in, as reviewed: "software
		 * developers", "office workers", "everyone". How an applicant is known
		 * to be in one is code (LINES_OF_WORK in job/assumed-levels.ts); a line
		 * of work it cannot recognise applies to no one.
		 */
		assumed_for: varchar({ length: 32 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull()
	},
	(table) => [uniqueIndex('skill_concepts_slug_key').on(table.slug)]
);

/**
 * Surface forms that mean the same concept: "NodeJS", "node.js", "Node".
 *
 * Distinct from `skill_relations`, deliberately. An alias is the SAME concept
 * spelled differently and carries no direction; a relation holds between two
 * DIFFERENT concepts and its direction is the entire point. Collapsing them
 * would make "React" an alias of "JavaScript" the first time someone was
 * sloppy, and every match downstream would inherit it.
 */
export const skill_aliases = pgTable(
	'skill_aliases',
	{
		id: serial().primaryKey().notNull(),
		concept_id: integer().notNull(),
		/** Normalized the same way as `skill_concepts.slug`. */
		alias: varchar({ length: 255 }).notNull(),
		/** What proposed it: "llm", "manual", "seed". */
		source: varchar({ length: 32 }).default('llm').notNull(),
		/**
		 * Null until a human accepts it, and unapproved aliases are not resolved.
		 *
		 * Same gate as `skill_relations`, and for the same reason rather than for
		 * symmetry: a wrong alias is at least as damaging as a wrong relation.
		 * "React" recorded as an alias of "Vue" would not merely add a bad edge —
		 * it would make one concept answer for the other everywhere, in both
		 * directions, with no traversal to inspect.
		 */
		approved_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** Set when a reviewer says no. See `skill_relations.rejected_at`. */
		rejected_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull()
	},
	(table) => [
		uniqueIndex('skill_aliases_alias_key').on(table.alias),
		index('skill_aliases_concept_idx').on(table.concept_id),
		foreignKey({
			columns: [table.concept_id],
			foreignColumns: [skill_concepts.id],
			name: 'skill_aliases_concept_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Typed, DIRECTIONAL relations between concepts. The reason this table exists.
 *
 * Cosine similarity is symmetric and skill implication is not: React implies
 * JavaScript, JavaScript does not imply React, and both sit at the same
 * distance. Measured on 40 labelled pairs (planning/SKILL-ONTOLOGY.md §
 * Baseline), the embedding layer matched `Django → Python` AND `Python →
 * Django` — one symmetric number, both directions, one of them wrong.
 *
 * `relation` is a CLOSED vocabulary, and that closed list is the ontology:
 *
 *   broader   from is a KIND OF to.        React → JavaScript framework
 *   requires  from cannot be used without to. Django → Python
 *   covers    from is ONE ENTRY naming several skills, to is one of them.
 *                                              Vitest / Jest → Jest
 *
 * All three license a match upward, because all three mean the same thing to
 * the traversal: having `from` implies having `to`. `covers` is not a hierarchy
 * — nobody would call "Vitest / Jest" a kind of Jest — which is why it needed
 * its own name rather than being squeezed into `broader`, where the proposer
 * had been putting it. A fourth, `related` (Docker ↔ Kubernetes), is
 * deliberately NOT here: it is symmetric, so admitting it to the match path
 * would reintroduce the exact false positive this table exists to remove.
 *
 * `approved_at` is null until a human accepts it. Nothing unapproved may
 * influence matching — a wrong edge is invisible and global, changing every
 * future match for every profile with nothing to surface it.
 */
export const skill_relations = pgTable(
	'skill_relations',
	{
		id: serial().primaryKey().notNull(),
		from_id: integer().notNull(),
		to_id: integer().notNull(),
		relation: varchar({ length: 32 }).notNull(),
		/** What the proposer thought, 0-1. Kept for tuning the promotion cutoff. */
		confidence: doublePrecision(),
		/** How it got here: "llm", "manual", "seed". */
		source: varchar({ length: 32 }).default('llm').notNull(),
		approved_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * Set when a reviewer says no — and the reason the queue needs THREE states
		 * rather than two.
		 *
		 * Rejecting used to write `approved_at = NULL`, which is what a pending row
		 * already holds: the write succeeded, changed nothing, and the row came
		 * back in the queue looking exactly as it had. The button was dead for the
		 * only rows anyone presses it on.
		 *
		 * Deleting is not the alternative. `propose-skill-relations.ts` inserts
		 * `ON CONFLICT DO NOTHING`, so a deleted proposal is re-proposed on the next
		 * run and review becomes Sisyphean. The row stays and carries the verdict
		 * instead.
		 *
		 * Nothing downstream needs to know about it: every consumer filters on
		 * `approved_at IS NOT NULL`, and a rejected row has none. It is read by the
		 * review queue, which owes a reviewer the difference between "not looked at
		 * yet" and "looked at, no".
		 */
		rejected_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`now()`)
			.notNull(),
		/**
		 * When this row last changed, set by a DATABASE TRIGGER rather than by the
		 * code that writes it.
		 *
		 * The question it exists to answer is "did a verdict change without me
		 * changing it", and an application-set timestamp cannot answer that: it
		 * records only the writes that went through the path you already trust.
		 * There are twelve `UPDATE skill_relations` statements across the review
		 * actions, `approve-skill-relations.ts`, `audit-skill-ontology.ts` and
		 * `skill-relation-edit.ts`, plus whatever anyone types into psql — and the
		 * write worth catching is by definition the one that skipped the list.
		 *
		 * Hence `skill_relations_touch` in migration 0030, which fires on every
		 * UPDATE regardless of origin. NULL means "not written since 2026-08-29",
		 * not "never written"; backfilling it from `date_created` would have
		 * invented an edit history that does not exist.
		 *
		 * Caveat worth knowing: `drizzle-kit push` does not create triggers, so a
		 * database stood up by `push` rather than by the migrations has the column
		 * and not the trigger. `check-migrations.ts` compares columns, indexes and
		 * sequences, so it will not notice either. Build dev with
		 * `migrate-deploy.ts`, which is what the CLAUDE.md flow already says.
		 */
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// One verdict per ordered pair per relation type. The pair is ORDERED —
		// (React, JavaScript, broader) and (JavaScript, React, broader) are
		// different claims and exactly one of them is true.
		uniqueIndex('skill_relations_edge_key').on(table.from_id, table.to_id, table.relation),
		index('skill_relations_from_idx').on(table.from_id),
		index('skill_relations_to_idx').on(table.to_id),
		foreignKey({
			columns: [table.from_id],
			foreignColumns: [skill_concepts.id],
			name: 'skill_relations_from_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.to_id],
			foreignColumns: [skill_concepts.id],
			name: 'skill_relations_to_foreign'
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
		 * up to `corpus_picks_per_day` career-site postings for this profile and
		 * imports them as `job_importers.source = 'corpus'`. Off stops the nightly
		 * run and leaves the jobs found so far.
		 */
		corpus_picks_enabled: boolean().default(true).notNull(),
		corpus_picks_per_day: integer().default(10).notNull(),
		/**
		 * Remote jobs fenced to other countries count as within reach ("Remote
		 * (Canada)", "US only"): for a contractor who works for companies
		 * abroad. Off, the picks rank such a job out of reach.
		 */
		remote_abroad: boolean().default(false).notNull(),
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
		corpus_rerun_at: timestamp({ withTimezone: true, mode: 'date' })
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
		 * few hours. The tolerance is NOT in here: Match Config's
		 * `below_ask_tolerance_pct` is applied when reading, so changing it
		 * needs no rewrite. Never part of the score.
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
		score_uncapped: integer()
	},
	(table) => [
		index('job_matches_ai_chat_scoring_idx').on(table.ai_chat_scoring),
		index('job_matches_profile_score_idx').on(table.profile_id, table.score.desc()),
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

export const jobs = pgTable(
	'jobs',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		source_url: varchar({ length: 2048 }),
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
		/** Snapshot of the platform's URL at the moment the run was queued. */
		target_url: text().notNull(),
		/** queued | running | success | error | cancelled */
		status: varchar({ length: 50 }).notNull().default('queued'),
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		finished_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		error_message: text(),
		/** User-id of the admin who triggered the run. */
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
		}).onDelete('cascade')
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
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table): PgTableExtraConfigValue[] => [
		index('profile_field_variants_lookup').on(table.profile_id, table.field),
		index('profile_field_variants_entity_idx').on(table.entity_type, table.entity_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_field_variants_profile_foreign'
		}).onDelete('cascade')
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

export const tech_skill_types = pgTable(
	'tech_skill_types',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		slug: varchar({ length: 255 })
	},
	(table) => [uniqueIndex('tech_skill_types_slug_key').using('btree', table.slug.asc().nullsLast())]
);

export const sessions = pgTable(
	'sessions',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		token: varchar({ length: 255 }).notNull(),
		expiresAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		ipAddress: varchar({ length: 255 }),
		userAgent: text(),
		createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('session_token_unique').using('btree', table.token.asc().nullsLast()),
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'session_userid_foreign'
		}).onDelete('cascade')
	]
);

export const verifications = pgTable('verifications', {
	id: text().primaryKey().notNull(),
	identifier: varchar({ length: 255 }).notNull(),
	// `text`, not the varchar(255) better-auth's scaffold ships: this column
	// carries JSON payloads for both invite flavours (admin invites now include
	// plan + device grants), and a 255-char ceiling turns a long name into a
	// failed insert at invite time. See auth/invite-grants.ts.
	value: text().notNull(),
	expiresAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
	createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
});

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

export const users = pgTable('users', {
	id: text().primaryKey().notNull(),
	email: varchar({ length: 255 }).notNull(),
	emailVerified: boolean().default(false),
	name: varchar({ length: 255 }),
	image: varchar({ length: 255 }),
	createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	is_admin: boolean().default(false).notNull(),
	is_staff: boolean().default(false).notNull(),
	is_approved: boolean().default(false).notNull(),
	// Ephemeral account minted by a demo invite link (see demo_links). Gates
	// destructive device/account controls and is excluded from real-user metrics.
	is_demo: boolean().default(false).notNull(),
	// The curated source account whose profile is cloned into each demo user.
	// Never a real login; excluded from user lists. Authored on dev, shipped as a
	// fixture (demo:export-template / demo:seed-template).
	is_demo_template: boolean().default(false).notNull(),
	timezone: varchar({ length: 100 }),
	time_format: varchar('time_format', { length: 10 }),
	// Set when the account holder asks to be deleted. Access is revoked the
	// moment this is stamped; the row itself survives a 30-day grace window so
	// a mistake (or a compromised session making the request) is recoverable,
	// and so erasure completes at the same time the nightly backups holding the
	// data roll off. The reaper in $lib/server/account/delete is what finally
	// removes the row. Null means no pending deletion — an account that was
	// restored is indistinguishable from one that never asked, deliberately.
	deletion_requested_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// An admin has shut the account out without deleting it (abuse, a payment
	// dispute, a compromised login). Set and cleared by
	// $lib/server/account/suspend; the auth gates refuse it the way they refuse
	// a pending deletion, and the reason is what the account holder is shown.
	suspended_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	suspended_reason: text(),
	// The terms the account holder last agreed to, and when. Set at signup by
	// the user-create hook in auth/better-auth.ts; `legal_acceptances` keeps
	// every acceptance, this is only the latest. Null on accounts that predate
	// it and on in-process ones (invites, demo users). See $lib/legal.
	terms_accepted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	terms_version: varchar({ length: 32 }),
	// When the person last used SJS: a signed-in request or an MCP call, stamped
	// at most once an hour by $lib/server/account/last-seen. Matching and
	// scheduled searches stop for an account nobody has used for a month and
	// start again on the next visit (the idle rule in account/spend-eligibility).
	// Null means never stamped; the rule then measures from `createdAt`.
	last_seen_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// When the person agreed to have their visits linked to their account in
	// our own analytics (Umami's identify call in the root layout). Null means
	// no consent, which is the default: without it the visits are anonymous
	// statistics and nothing ties them to a person. Set and cleared from
	// /data/privacy; the link itself is removed from Umami after 30 days
	// (sjs-ops umami/prune.sh), so withdrawing is also forgetting.
	analytics_consented_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// Two-step sign-in is on: after the password, signing in asks for a code
	// from the account's authenticator app (`two_factors` holds the secret).
	// Written by better-auth's two-factor plugin, hence its spelling. An admin
	// or staff flag counts only on an account that has it on
	// ($lib/server/auth/second-factor).
	twoFactorEnabled: boolean().default(false)
});

/**
 * One row per erased account — the proof the erasure happened, kept once the
 * thing it describes is gone.
 *
 * It deliberately carries **no** identifying field: `account_ref` is a SHA-256
 * of the deleted user id, which answers "was this account deleted, and when"
 * for anyone who already knows the id, and answers nothing at all to anyone
 * who doesn't. Keeping the email here would recreate the record we just
 * promised to destroy.
 *
 * The counts are what the reap actually did rather than what it intended. If
 * `unlink_failures` is non-zero, bytes survived the request and somebody has to
 * go and look.
 */
export const account_deletions = pgTable(
	'account_deletions',
	{
		id: serial().primaryKey().notNull(),
		account_ref: varchar({ length: 64 }).notNull(),
		requested_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		completed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// `user` = they asked; `admin` = staff erased it on their behalf.
		requested_by: varchar({ length: 16 }).default('user').notNull(),
		profiles_deleted: integer().default(0).notNull(),
		files_deleted: integer().default(0).notNull(),
		blobs_unlinked: integer().default(0).notNull(),
		unlink_failures: integer().default(0).notNull()
	},
	(table) => [uniqueIndex('account_deletions_ref_unique').on(table.account_ref)]
);

/**
 * What an admin opened, and what staff rights were used for outside the admin
 * pages: one row per request, written before the request is answered.
 *
 * An admin can open any account as its user, read stored mail and AI answers
 * and download any file, and until this table nothing said that it had
 * happened. $lib/server/admin/access-log writes it and says what a row is.
 *
 * Append-only: no code changes a row, and the only delete is the prune that
 * ends the window (`SJS_ADMIN_ACCESS_LOG_DAYS`, a year unless set).
 *
 * Neither account column is a foreign key, because the record has to outlive
 * the accounts it names. An erasure replaces the id of the account that was
 * looked at with the same opaque reference `account_deletions` keeps
 * (`erased:<sha256>`), so the row still says that an account was opened and
 * no longer says whose. The id of the account whose rights were used is
 * never replaced.
 */
export const admin_access_log = pgTable(
	'admin_access_log',
	{
		id: serial().primaryKey().notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// `admin` | `as_user` | `staff`; see ADMIN_ACCESS_KINDS.
		kind: varchar({ length: 16 }).notNull(),
		// The signed-in account whose rights were used.
		admin_user_id: text().notNull(),
		// The account whose data the request was about, where the request names
		// one: the account opened as its user, or the user an admin page is for.
		target_user_id: text(),
		method: varchar({ length: 8 }).notNull(),
		// The route that ran (`/(app)/admin/users/[id]`), and the path as sent.
		route: text(),
		path: text().notNull(),
		// The query string with only the values that name a record or a filter
		// kept; anything typed into a search box is left out.
		query: text(),
		// The form action a POST named (`impersonate`, `suspend_account`).
		action: varchar({ length: 64 }),
		// What was opened, when a handler says so itself: `job:123`.
		subject: varchar({ length: 64 }),
		ip_address: varchar({ length: 64 }),
		user_agent: varchar({ length: 255 })
	},
	(table) => [
		index('admin_access_log_created_idx').on(table.created_at),
		index('admin_access_log_target_idx').on(table.target_user_id, table.created_at),
		index('admin_access_log_admin_idx').on(table.admin_user_id, table.created_at)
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

/**
 * Every time someone agreed to a legal text: the terms at signup, and the
 * waiver of the 14-day withdrawal right before a purchase starts the service.
 *
 * Append-only. "Which version did they agree to, and when" is the question a
 * dispute asks, so a later acceptance adds a row rather than overwriting one.
 * `detail` holds what the acceptance was for (the price, the plan change)
 * where the document alone does not say. Goes with the account on erasure.
 */
export const legal_acceptances = pgTable(
	'legal_acceptances',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		// `terms` | `withdrawal_waiver` | `special_categories`; see
		// $lib/server/legal. A special-category row with `detail.withdrawn` is
		// the consent taken back.
		document: varchar({ length: 32 }).notNull(),
		version: varchar({ length: 32 }).notNull(),
		accepted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		detail: jsonb()
	},
	(table) => [
		index('legal_acceptances_user_idx').on(table.user_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'legal_acceptances_user_foreign'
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

export const tech_skill_categories = pgTable(
	'tech_skill_categories',
	{
		id: integer()
			.default(sql`nextval('tech_skill_categories_id_seq'::regclass)`)
			.primaryKey()
			.notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		profile_id: integer().notNull(),
		fa_icon: varchar({ length: 255 }),
		tags: json(),
		note: text()
	},
	(table) => [
		index('tech_skill_categories_profile_idx').on(table.profile_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'tech_skill_categories_profile_foreign'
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

export const tech_skills = pgTable(
	'tech_skills',
	{
		id: serial().primaryKey().notNull(),
		status: varchar({ length: 255 }).default('draft').notNull(),
		sort: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ withTimezone: true, mode: 'date' }),
		name: varchar({ length: 255 }),
		category_id: integer().notNull(),
		level: varchar({ length: 255 }),
		tech_type_id: integer(),
		years_experience: integer(),
		tags: json(),
		/**
		 * The shared concept this row names, once resolved. Nullable forever:
		 * the applicant types free text and the vocabulary will never cover all
		 * of it, so an unresolved skill must keep working exactly as it does
		 * today rather than falling out of matching.
		 */
		concept_id: integer()
	},
	(table) => [
		index('tech_skills_category_idx').on(table.category_id),
		index('tech_skills_concept_idx').on(table.concept_id),
		foreignKey({
			columns: [table.concept_id],
			foreignColumns: [skill_concepts.id],
			name: 'tech_skills_concept_foreign'
			// The vocabulary is shared and rebuildable; a concept disappearing
			// must not take the applicant's own skill row with it.
		}).onDelete('set null'),
		foreignKey({
			columns: [table.category_id],
			foreignColumns: [tech_skill_categories.id],
			name: 'tech_skills_category_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.tech_type_id],
			foreignColumns: [tech_skill_types.id],
			name: 'tech_skills_tech_type_foreign'
		})
	]
);

/**
 * The second step of signing in, for an account that has turned it on: the
 * secret its authenticator app counts from, and the backup codes for when the
 * app is gone. One row per account.
 *
 * better-auth's two-factor plugin owns this table and its column names. Both
 * `secret` and `backupCodes` are encrypted with the instance's auth secret
 * (`SJS_AUTH_SECRET`), so a copy of the database alone does not hand out
 * working codes, and so a change of that secret makes every row here
 * unreadable: see `scripts/reset-two-factor.ts`.
 *
 * `verified` is false between asking for a secret and proving the app shows
 * the right code; the account only counts as protected once it is true. The
 * last two columns are the plugin's own lockout, ten wrong codes in a row.
 */
export const two_factors = pgTable(
	'two_factors',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		secret: text().notNull(),
		backupCodes: text().notNull(),
		verified: boolean().default(true),
		failedVerificationCount: integer().default(0),
		lockedUntil: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('two_factors_user_unique').on(table.userId),
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'two_factors_userid_foreign'
		}).onDelete('cascade')
	]
);

export const accounts = pgTable(
	'accounts',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		accountId: varchar({ length: 255 }).notNull(),
		providerId: varchar({ length: 255 }).notNull(),
		accessToken: text(),
		refreshToken: text(),
		accessTokenExpiresAt: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		refreshTokenExpiresAt: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		scope: varchar({ length: 255 }),
		idToken: text(),
		password: varchar({ length: 255 }),
		createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'account_userid_foreign'
		}).onDelete('cascade')
	]
);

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

/**
 * API keys identify a physical device (the user's machine running the
 * desktop tunnel client). Owned by the user, not any one profile — the
 * device is the same machine regardless of which profile is active. The
 * tunnel server registers each connection under the owning user_id so
 * every profile of that user sees the device as online.
 */
export const api_keys = pgTable(
	'api_keys',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		name: varchar({ length: 255 }).notNull(),
		key_hash: varchar({ length: 64 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		),
		expires_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		last_used: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		revoked: boolean().default(false).notNull(),
		/**
		 * The key itself, AES-256-GCM encrypted (see auth/crypto.ts).
		 *
		 * Stored at all — unlike a password — because this is a DEVICE key: it gets
		 * pasted into a long-lived tunnel-client config on a NAS or desktop, and the
		 * owner has to be able to read it back rather than reconfigure the device
		 * every time they lose it. It used to be stored as plaintext beside its own
		 * sha256, which made the hash decorative: anyone who could read the table had
		 * working credentials, and this project has already had to rewrite git
		 * history once to purge real-data database dumps.
		 *
		 * `text`, not the varchar(100) it replaces — the ciphertext is 128 base64
		 * chars for a 68-char key, and a wrapped secret has no natural width.
		 */
		key_encrypted: text()
	},
	(table) => [
		uniqueIndex('api_keys_key_hash_key').using('btree', table.key_hash.asc().nullsLast()),
		index('idx_api_keys_user').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'api_keys_user_foreign'
		}).onDelete('cascade')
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

export const ai_chats = pgTable(
	'ai_chats',
	{
		id: serial().primaryKey().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		profile_id: integer().notNull(),
		system_prompt: text().notNull(),
		user_prompt: text().notNull(),
		full_prompt: text(),
		response: text(),
		context: json(),
		/**
		 * What retrieval actually put in front of the model for this call: the
		 * projects, stories and past application texts it cited, the ranker and
		 * score behind each, and the sources that were requested and dropped or
		 * came back empty. See documents/retrieval-record.ts.
		 *
		 * A separate column from `context` (which holds the same evidence as
		 * rendered prose, among everything else) precisely so it OUTLIVES it:
		 * ai-chats/retention.ts nulls `full_prompt` and `context` on old rows
		 * because together they are ~45 kB of a 47 kB row, and this is a few
		 * hundred bytes answering the questions that get asked afterwards.
		 */
		retrieval: json(),
		/**
		 * What the assistant was allowed to propose on this turn, and what it
		 * nearly was: every capability resolved, which tier it came from, and
		 * whether it survived the 22k block budget. Null on every row that is not
		 * an agent-chat turn — the four editors propose nothing.
		 *
		 * Exempt from the retention pass for the same reason as `retrieval`: a few
		 * hundred bytes answering "why did it not offer to fix that", which is
		 * asked long after the prompt stops being worth keeping. See
		 * ai-chat/capability-record.ts.
		 */
		capabilities: json(),
		followup_to: integer(),
		/**
		 * The first call of a turn that made several (ai-chat/agent): this row
		 * is one of its later rounds. Null on the first row and on every
		 * single-call generation, so `parent_id IS NULL` counts turns and the
		 * rest counts the extra calls per turn (planning/ASSISTANT-AGENT.md
		 * § Records and tracing). Each row prices its own call.
		 */
		parent_id: integer(),
		error: text(),
		/**
		 * The key in prompt-templates.ts this call rendered, and
		 * `promptFingerprint` of that template as it stood when the call ran.
		 *
		 * Null on rows written before 2026-09-24. Those can only be matched to a
		 * template by their stored text, which is what /admin/costs did for every
		 * row: any edit to a template broke the match for its older rows. The
		 * fingerprint says which version of the template ran, so a row can be
		 * matched to the smoke run or golden run that tested it (planning/
		 * LANGFUSE.md, change 1).
		 */
		prompt_key: varchar({ length: 255 }),
		prompt_fingerprint: varchar({ length: 16 }),
		provider: varchar({ length: 255 }),
		model: varchar({ length: 255 }),
		request_type: varchar({ length: 255 }),
		input_tokens: integer(),
		output_tokens: integer(),
		total_tokens: integer(),
		/**
		 * The part of `input_tokens` the provider served from a cached prefix — a
		 * subset of it, not an addition. Null on rows written before this existed,
		 * and on providers that report nothing.
		 *
		 * Here rather than only in the charge metadata because it is the number that
		 * decides whether prompt caching is worth engineering: Gemini 2.5 caches
		 * implicitly, so this can be non-zero without anyone having built anything,
		 * and until it was recorded a cached turn and an uncached one looked
		 * identical.
		 */
		cached_input_tokens: integer(),
		/**
		 * Thinking billed at the output rate and NOT counted in `output_tokens`
		 * (TokenUsage.reasoningTokens): an addition, unlike `cached_input_tokens`.
		 * Gemini 2.5's thoughts, which were counted nowhere before 2026-09-24.
		 * `total_tokens` includes them on every row that records this, because
		 * credits are charged on everything a call spends; on older rows it is
		 * input plus output only. See TokenUsage.totalTokens.
		 */
		reasoning_tokens: integer(),
		/**
		 * Wall time of the model call in milliseconds, retries and any fallback
		 * included, and a few for a response-cache hit. Recorded on failures too.
		 * `date_created` is stamped before the call and `date_updated` is never
		 * set, so until this existed there was no latency anywhere.
		 */
		duration_ms: integer(),
		credits_charged: integer(),
		/**
		 * The Langfuse trace the row was made in, when that trace was recorded: its
		 * own, seeded from the row's id (aiChatTraceSeed), or the unit of work it
		 * was a step of, such as a match or a job import, which a seed cannot
		 * find. Null with telemetry off, for a trace the sampler dropped, and on
		 * rows from before 2026-09-26. /admin/ai-chats links to it.
		 */
		trace_id: varchar({ length: 32 }),
		/**
		 * The Langfuse generation that wrote `response`, in that trace. What an
		 * applicant does with the answer is scored on it (monitoring/
		 * product-scores.ts), which is what lets Langfuse add those scores up by
		 * the prompt version the generation ran. Null wherever `trace_id` is.
		 */
		observation_id: varchar({ length: 16 })
	},
	(table) => [
		index('ai_chats_profile_id_idx').on(table.profile_id),
		index('ai_chats_followup_to_idx').on(table.followup_to),
		index('ai_chats_parent_id_idx').on(table.parent_id),
		index('ai_chats_request_type_idx').on(table.request_type),
		index('ai_chats_date_created_idx').on(table.date_created),
		foreignKey({
			columns: [table.followup_to],
			foreignColumns: [table.id],
			name: 'ai_chats_followup_to_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.parent_id],
			foreignColumns: [table.id],
			name: 'ai_chats_parent_id_foreign'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'ai_chats_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * "A generation is currently running for this entity." A row exists only while
 * an LLM generation/followup is in flight (inserted when it starts, deleted in a
 * finally when it ends), so an editor reloaded mid-generation can show a
 * resumable "AI is working…" state instead of losing the spinner. Keyed by
 * (entity_type, entity_id) — entity_type is "story" | "letter" | "question".
 * `started_at` bounds a crashed generation via a staleness TTL (see
 * ai-generation-status.ts); the row is not a foreign key so it can't wedge
 * deletes and works for any future AI surface.
 */
export const ai_generations = pgTable(
	'ai_generations',
	{
		id: serial().primaryKey().notNull(),
		entity_type: varchar({ length: 50 }).notNull(),
		entity_id: integer().notNull(),
		mode: varchar({ length: 50 }),
		started_at: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [uniqueIndex('ai_generations_entity_unique').on(table.entity_type, table.entity_id)]
);

/**
 * A personal-assistant chat thread, belonging to a user AND a profile.
 *
 * It used to be scoped to the user alone, on the theory that a thread should
 * survive a profile switch — `profile_id` was written on every row and read by
 * nothing. That theory doesn't hold: every turn is answered from the active
 * profile's material and each message records the profile it was sent under, so
 * a thread carried across a switch is one whose second half is about a
 * different applicant, with nothing in the transcript marking where. The pair
 * is now the identity, and the endpoints match on both.
 */
export const agent_conversations = pgTable(
	'agent_conversations',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		profile_id: integer().notNull(),
		title: varchar({ length: 255 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		last_message_at: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// Covers the history list exactly: filter on (user, profile), take the most
		// recent 100 by last_message_at. Replaces a user_id-only index, which this
		// one's leftmost prefix already serves — nothing queries this table by user
		// alone, and the two remaining lookups go through the primary key.
		index('agent_conversations_user_profile_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.profile_id.asc().nullsLast(),
			table.last_message_at.desc().nullsFirst()
		),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'agent_conversations_user_foreign'
		}).onDelete('cascade'),
		// Cascade, like the 30-odd other profile-owned tables and like user_id above.
		// Without it `profile_id NOT NULL` would be only half true: deleting a
		// profile (the settings page does) would leave threads pointing at a row that
		// no longer exists, unlistable by the query above and reachable by nothing.
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'agent_conversations_profile_foreign'
		}).onDelete('cascade')
	]
);

export const agent_messages = pgTable(
	'agent_messages',
	{
		id: serial().primaryKey().notNull(),
		conversation_id: integer().notNull(),
		role: varchar({ length: 16 }).notNull(),
		content: text().notNull(),
		// The profile this turn was sent under (assistant personalization context).
		profile_id: integer(),
		// Links an assistant turn to its ai_chats audit row for token/credit accounting.
		ai_chat_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('agent_messages_ai_chat_id_idx').on(table.ai_chat_id),
		index('agent_messages_conversation_idx').using(
			'btree',
			table.conversation_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.conversation_id],
			foreignColumns: [agent_conversations.id],
			name: 'agent_messages_conversation_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.ai_chat_id],
			foreignColumns: [ai_chats.id],
			name: 'agent_messages_ai_chat_foreign'
		}).onDelete('set null')
	]
);

/**
 * Edits an assistant turn proposed, each pending its own decision — see
 * ai-chat/capabilities.ts.
 *
 * A row per proposal rather than a column on the turn, because one message can
 * propose several: asked to fix a salary *and* rewrite a description, the
 * assistant answers with one entry per capability, and each becomes its own
 * card with its own Apply button. That is the whole reason this is a table —
 * `applied_at` has to be per proposal, or accepting the salary fix would mark
 * the rewrite accepted too.
 *
 * `fields` and `rationale` are the model's, so both are re-validated and
 * re-authorized at apply time. Nothing here is trusted on the way back out.
 */
export const agent_message_proposals = pgTable(
	'agent_message_proposals',
	{
		id: serial().primaryKey().notNull(),
		message_id: integer().notNull(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		rationale: text().notNull().default(''),
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What the fields above held before — captured when the proposal was made,
		 * and rewritten at apply time with what the write actually replaced.
		 *
		 * Two things depend on it. An applied proposal had no readable history: the
		 * transcript only re-reads current values for PENDING ones, so an applied
		 * change rendered against `{}` and every field claimed to have been empty
		 * before — a salary corrected from 75000 to 55000 read back as "— → 55,000".
		 *
		 * And nothing a capability writes is reversible. `applyJobFields` keeps no
		 * audit trail and only profiles, letters, questions, stories and cheat sheets
		 * have version tables, so a rewritten job description used to be gone. This
		 * is the before-image that makes an undo possible at all.
		 *
		 * Null on rows written before this column existed; those keep the old
		 * behaviour rather than inventing a history for themselves.
		 */
		previous: jsonb().$type<Record<string, unknown>>(),
		target: jsonb().$type<{ id: number; label: string }>().notNull(),
		/**
		 * The row an accepted `add_*` created, written at apply time.
		 *
		 * `target` cannot say it. An add is addressed to the profile — or to the
		 * application an entry is filed under — because when the proposal is made
		 * there is no row yet, so what a card records as its target is the list
		 * that grew rather than the thing that appeared.
		 *
		 * That absence is what let one project be added twice. A later turn is
		 * replayed to the model as its own prose and nothing else, so an assistant
		 * that had proposed a project, watched it accepted, and was then handed the
		 * user's rewrite of it had no way to know its draft had become a row: it
		 * proposed the add again, and the second card produced a duplicate. This is
		 * the id that makes "you added that already — correct it, at this id"
		 * something the transcript can state instead of something to infer from a
		 * name in a list.
		 *
		 * Null for every edit, and for an add nobody accepted — both mean no row
		 * came out of this proposal, which is the same answer for two reasons the
		 * reader can tell apart with `applied_at`.
		 */
		created_row: jsonb().$type<{ id: number; label: string }>(),
		applied_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * What the direct-write gate made of this proposal, when it was asked
		 * (`ai-chat/direct-log.ts`): `direct` when it was written without a click,
		 * otherwise why it stayed a card — the rule that said so, `unmarked` for a
		 * turn that came without the client's paste marks, `refused` for one the
		 * gate passed and the write then turned down.
		 *
		 * One column rather than a boolean, because the trial this exists for is
		 * measured by which rule cost which click, and a card that says only
		 * "not direct" cannot be told apart from a card for any other reason.
		 * Null when the gate never ran: the flag was off, or the capability is not
		 * one it can wave through.
		 */
		disposition: varchar({ length: 32 }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// Every read is "the proposals for these messages" — the transcript endpoint
		// fetches them for a whole thread at once.
		index('agent_message_proposals_message_idx').on(table.message_id),
		foreignKey({
			columns: [table.message_id],
			foreignColumns: [agent_messages.id],
			name: 'agent_message_proposals_message_foreign'
		}).onDelete('cascade')
	]
);

/**
 * Every write the capability registry has made, whoever made it.
 *
 * ## Why it is not a column on the proposal
 *
 * `agent_message_proposals` already carries a `previous`, and promoting it here
 * was the original sketch. It cannot be promoted, because the two have
 * different *lifetimes*: proposals cascade from `agent_messages`, which cascade
 * from a conversation, and conversations get pruned. A record of what was
 * changed that disappears when the chat it was requested in is deleted is not a
 * record. So the proposal keeps its own before-image for the card it renders,
 * and this table keeps one for the change itself.
 *
 * They also answer different questions. A proposal exists whether or not anyone
 * accepted it; a row here exists only because something was written.
 *
 * ## Why it exists at all
 *
 * Nothing a capability writes is otherwise recoverable — `applyJobFields` keeps
 * no audit trail, and only profiles, letters, questions, stories and cheat
 * sheets have version tables — so a rewritten summary used to be simply gone.
 * And the chat is about to stop being the only writer: an MCP server calls
 * `executeCapability` with nobody watching, which is the case
 * `docs/PROMPT-INJECTION.md` rates on the assumption that a human clicks Apply.
 * Being able to say what changed, when, and through which surface is what makes
 * that reviewable after the fact.
 */
export const capability_edits = pgTable(
	'capability_edits',
	{
		id: serial().primaryKey().notNull(),
		/**
		 * Whose feed this appears in. The profile rather than the user because
		 * that is what a capability authorizes against — `CapabilityActor` is a
		 * profile and a staff flag — and every capability's target is reachable
		 * from one.
		 */
		profile_id: integer().notNull(),
		/**
		 * Which surface made it: `chat` today, `mcp` next.
		 *
		 * Text rather than an enum, for the reason `capability` is text: the code
		 * is the authority, and a migration to add a surface is a migration to
		 * write nothing. `ui` is deliberately NOT in use — form actions write
		 * through `profile/write.ts` and never touch the registry, so claiming
		 * them here would be a column that lies by omission.
		 */
		source: varchar({ length: 16 }).notNull(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		/**
		 * The `CapabilityTarget` as it was when the write landed, stored whole.
		 *
		 * Typed as the two fields every target has plus the two some carry, rather
		 * than as the pair alone. What goes in is whatever the resolver built, and
		 * `path` is the row's own page — which is what the changes feed links to,
		 * and what a type naming only `id` and `label` hid from the reader that
		 * wanted it. No migration: the column was always jsonb and always held
		 * this.
		 */
		target: jsonb().$type<{ id: number; label: string; match?: string; path?: string }>().notNull(),
		/** What was written. */
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What it replaced — the before-image, read inside the same call that did
		 * the write. This is the whole of what an undo has to work from.
		 *
		 * Usually the old values of the fields above, one for one. A capability
		 * whose write is not a field patch says otherwise through `beforeImage`:
		 * `hide_*` carries no fields and records the document tags it overwrote.
		 */
		previous: jsonb().$type<Record<string, unknown>>().notNull(),
		/** Set when the change was undone, so the feed can say so without deleting the record. */
		reverted_at: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * The assistant's proposal this change applied, when it applied one. So an
		 * Undo knows which answer it took back, and is scored against it.
		 */
		proposal_id: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// The only read: this profile's changes, newest first.
		index('capability_edits_profile_idx').on(table.profile_id, table.date_created),
		index('capability_edits_proposal_idx').on(table.proposal_id),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'capability_edits_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.proposal_id],
			foreignColumns: [agent_message_proposals.id],
			name: 'capability_edits_proposal_foreign'
		}).onDelete('set null')
	]
);

/**
 * What the applicant has told the assistant to keep to, across the whole
 * profile: "no defence work", "never open a letter with 'I am excited to'".
 *
 * The standing-preference half of profile memory (planning/PROFILE-MEMORY.md).
 * Rendered whole into every prompt that asks for it and never ranked, so a
 * stated limit cannot lose a budget contest to trivia — see ai-chat/directives.ts.
 *
 * ## One live row per topic, and the old ones stay
 *
 * `topic` is the supersede key. A new statement on a topic does not edit the
 * old row: it is written as a new one and the old row's `superseded_by` points
 * at it, so every change is a pair the applicant can read and reverse, and a
 * rewrite cannot quietly lose half of what they said. Stopping one sets
 * `retired_at` instead, since there is nothing to point at. Live means both are
 * null.
 */
export const profile_directives = pgTable(
	'profile_directives',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** A key of DIRECTIVE_TOPICS. Text, not an enum: the code is the authority. */
		topic: varchar({ length: 64 }).notNull(),
		/** What they said, in their own words where possible. */
		statement: text().notNull(),
		/**
		 * Which generations read it: the assistant always, cover letters and
		 * application answers where the topic is about writing. Never the matcher
		 * — see Rule 4 in the plan.
		 */
		applies_to: jsonb().$type<string[]>().default(['chat']).notNull(),
		/** When they said it. Kept apart from `date_created` so an import keeps the original date. */
		stated_at: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		/** Which surface wrote it: `{type: 'chat' | 'mcp' | 'ui' | 'import' | 'undo'}`. */
		source: jsonb().$type<{ type: string }>().notNull(),
		/** The row that replaced this one. Null while it is live, or once it was stopped. */
		superseded_by: integer(),
		/** Set when they stopped it without a replacement. */
		retired_at: timestamp({ withTimezone: true, mode: 'date' }),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		date_updated: timestamp({ withTimezone: true, mode: 'date' })
	},
	(table) => [
		// The history read, and the cascade: FKs are not indexed for free here.
		index('profile_directives_profile_idx').on(table.profile_id),
		// One live row per topic, held by the database rather than by the write
		// path alone: two proposals applied at once would otherwise both find no
		// live row to supersede and leave two. Also the index the live read uses.
		uniqueIndex('profile_directives_live_topic_idx')
			.on(table.profile_id, table.topic)
			.where(sql`superseded_by IS NULL AND retired_at IS NULL`),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'profile_directives_profile_foreign'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.superseded_by],
			foreignColumns: [table.id],
			name: 'profile_directives_superseded_by_foreign'
		})
	]
);

/**
 * Credentials for the MCP server: one key, one profile, one scope.
 *
 * ## Why this is not a scope column on `api_keys`
 *
 * That was the plan, and it is unsafe. `api_keys` rows are **devices** — the
 * key gets pasted into a tunnel client on a NAS, and holding one means being
 * able to drive a browser on the owner's machine. Two independent verifiers
 * read that table: `auth/api-key.ts` (which the job-import endpoints use) and a
 * hand-rolled copy in the cloud tree's tunnel server, which cannot import the
 * SvelteKit DB adapter and so re-implements the lookup in its own SQL.
 *
 * Neither reads a scope, and one of them lives in a different repository. So a
 * key minted as `read` and handed to a third-party agent would authenticate as
 * a device against both of them: a "read-only" credential whose real blast
 * radius includes the applicant's browser. A separate table cannot be confused
 * for a device by code that never queries it, which is a guarantee a column
 * cannot give.
 *
 * The prefix differs for the same reason (`sjsmcp_` against `sjs_`), so the two
 * are distinguishable before any lookup happens, and pasting one where the
 * other belongs fails at the format check.
 *
 * ## Why the profile is on the credential
 *
 * `api_keys` is deliberately user-scoped: a device is the same machine whichever
 * profile is active. This is the opposite — a capability authorizes against a
 * profile, and an agent should not be able to reach a second one by asking. The
 * binding is chosen once, in the app, where the consequences can be written out,
 * rather than in a per-call prompt inside someone else's client.
 */
export const mcp_keys = pgTable(
	'mcp_keys',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		/** The one profile this key may read and write. Never inferred at call time. */
		profile_id: integer().notNull(),
		name: varchar({ length: 255 }).notNull(),
		key_hash: varchar({ length: 64 }).notNull(),
		/**
		 * AES-256-GCM, same as `api_keys.key_encrypted` and for the same reason:
		 * this is pasted into a long-lived client config, and the owner has to be
		 * able to read it back rather than re-configure every client that holds it.
		 */
		key_encrypted: text(),
		/**
		 * `read` | `propose` | `write`. Text rather than an enum because the tier
		 * table in `mcp/tiers.ts` is the authority on what each one permits.
		 *
		 * Defaults to `propose`: the safe end. A key that can only ask is useless
		 * in a way the user notices immediately; one that can write more than they
		 * meant is not.
		 */
		scope: varchar({ length: 16 }).default('propose').notNull(),
		/**
		 * `record` | `documents` — the second dimension, and it grades READS.
		 *
		 * `scope` above says how far a key may write, and said nothing at all
		 * about what it may see. That was fine while the server returned an
		 * applicant's own structured rows; it stopped being fine when it learned
		 * to return the text of what other people sent them — a recruiter's email,
		 * an offer, an interview transcript, an uploaded archive. Those are the
		 * largest untrusted blocks this system holds, and handing them to an agent
		 * that also holds a write scope is the combination `PROMPT-INJECTION.md`
		 * §10 is about.
		 *
		 * So an applicant can now mint "my record, never my correspondence".
		 * Defaults to `record`, the closed end, and for the same reason `scope`
		 * defaults to `propose`: a key that sees too little is noticed in one
		 * call, and one that sees too much is not noticed at all.
		 */
		read_scope: varchar({ length: 16 }).default('record').notNull(),
		expires_at: timestamp({ withTimezone: true, mode: 'date' }),
		last_used: timestamp({ withTimezone: true, mode: 'date' }),
		/**
		 * What the client said it was at its last `initialize`: the handshake's
		 * `clientInfo`, its `title` where it gave one and its `name` otherwise.
		 *
		 * Self-reported, so a label and never evidence: anything holding the key
		 * can call itself "Claude Code". Only the key's owner sees it, and nothing
		 * is decided on it. What it adds is the difference between "something used
		 * this key" and "Claude Code 2.1 did", which is the question someone asks
		 * right after pasting a key into an app. Null until a client connects, and
		 * again after one that did not say. Capped to fit in `mcp/keys.ts`.
		 */
		client_name: varchar({ length: 100 }),
		client_version: varchar({ length: 50 }),
		revoked: boolean().default(false).notNull(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('mcp_keys_key_hash_key').on(table.key_hash),
		index('mcp_keys_user_idx').on(table.user_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'mcp_keys_user_foreign'
		}).onDelete('cascade'),
		// Revoking the profile revokes its keys. A key bound to a deleted profile
		// has nothing left to authorize against.
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'mcp_keys_profile_foreign'
		}).onDelete('cascade')
	]
);

/**
 * MCP tool calls per user per credit period: the counter behind the free
 * plan's allowance (planning/MCP-FREE-ALLOWANCE.md in sjs-ops).
 *
 * Per user, not per key, so a second key is not a second allowance. `period`
 * is the billing layer's period key: the credit period's start date in cloud,
 * the calendar month in oss. Only a `tools/call` that did not come back
 * `isError` counts.
 */
export const mcp_usage = pgTable(
	'mcp_usage',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		period: varchar({ length: 10 }).notNull(),
		calls: integer().default(0).notNull()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'mcp_usage_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('mcp_usage_user_id_period_key').on(table.user_id, table.period)
	]
);

/**
 * A write that was asked for by something that may not approve it.
 *
 * The counterpart to `capability_edits`: that table records writes that
 * happened, this one records writes that were *requested*. An approved request
 * becomes an edit, through the same `executeCapability` as every other write —
 * so approving here is not a second write path, and the result is undoable from
 * the same feed as everything else.
 *
 * ## Why not `agent_message_proposals`
 *
 * Same reason the edit log is not a column on it. Proposals cascade from
 * `agent_messages` → a conversation, and conversations get pruned; an MCP call
 * has no conversation to hang from in the first place. A pending change that
 * disappears is worse than one that was never made.
 *
 * ## Why the request is stored before the human sees it
 *
 * Because the record must not depend on the client. Elicitation, deep links and
 * inline confirmations are all things the *client* may or may not do; the row
 * exists either way, so "what did my agent ask for while I was away" has an
 * answer that no client capability can take away.
 *
 * Nothing here is trusted on the way back out. `fields` came from a model, so
 * approval re-authorizes, re-coerces and re-validates exactly as a chat
 * proposal does.
 */
export const capability_requests = pgTable(
	'capability_requests',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		/** Which surface asked. `mcp` today; the column exists so a second one can. */
		source: varchar({ length: 16 }).notNull(),
		/** Which credential asked, so revoking a key can be traced to what it wanted. */
		mcp_key_id: integer(),
		/** A key of CAPABILITIES. Text, not an enum: the registry is the authority. */
		capability: varchar({ length: 64 }).notNull(),
		target: jsonb().$type<{ id: number; label: string }>().notNull(),
		fields: jsonb().$type<Record<string, unknown>>().notNull(),
		/**
		 * What the row held when the request was made, for the diff the approver
		 * reads. Re-read at approval time before anything is written — this is what
		 * the card shows, not what the write acts on.
		 */
		previous: jsonb().$type<Record<string, unknown>>().notNull(),
		/** The agent's own account of why, shown to the human deciding. Untrusted text. */
		rationale: text().default('').notNull(),
		/** `pending` | `approved` | `rejected` | `replaced`. */
		status: varchar({ length: 16 }).default('pending').notNull(),
		decided_at: timestamp({ withTimezone: true, mode: 'date' }),
		/** The `capability_edits` row an approval produced, when it produced one. */
		edit_id: integer(),
		/**
		 * The request that took this one's place, when status is `replaced`: the
		 * same app asking again for the same entry, as a revision of this one.
		 * Always the newest, so an old link finds the version still waiting.
		 */
		replaced_by: integer(),
		date_created: timestamp({ withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		// The feed asks for this profile's pending ones, then its recent decided ones.
		index('capability_requests_profile_idx').on(table.profile_id, table.status, table.date_created),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'capability_requests_profile_foreign'
		}).onDelete('cascade'),
		// The request outlives the credential: revoking a key must not erase what it
		// asked for while it was valid.
		foreignKey({
			columns: [table.mcp_key_id],
			foreignColumns: [mcp_keys.id],
			name: 'capability_requests_key_foreign'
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
		stackoverflow_profile: varchar({ length: 255 }),
		headline: varchar({ length: 255 }),
		summary: text(),
		nationality: varchar({ length: 255 }),
		location_url: varchar({ length: 255 }),
		location_timezone: varchar({ length: 255 }),
		sort: integer(),
		country_code: varchar({ length: 10 }),
		is_default: boolean().default(false),
		slug: varchar({ length: 255 }),
		npm_profile: varchar({ length: 255 }),
		pypi_profile: varchar({ length: 255 }),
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
		browser_country_code: varchar({ length: 10 }),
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
		/** Percentages by kind of job, applied to either ask (`SalaryAdjustments`). */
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
		content: text(),
		ai_chat_id: integer(),
		status: varchar({ length: 255 }).default('draft').notNull(),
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
		user_request: text()
	},
	(table) => [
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
		user_request: text()
	},
	(table) => [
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

export const user_feedback_files = pgTable(
	'user_feedback_files',
	{
		id: serial().primaryKey().notNull(),
		user_feedback_id: integer().notNull(),
		file_id: uuid().notNull()
	},
	(table) => [
		index('user_feedback_files_file_idx').on(table.file_id),
		index('user_feedback_files_feedback_idx').using(
			'btree',
			table.user_feedback_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.user_feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'user_feedback_files_user_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'user_feedback_files_directus_files_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const user_feedback = pgTable(
	'user_feedback',
	{
		id: serial().primaryKey().notNull(),
		// The account that wrote it in the app, and the one that may read it
		// there. Null for a ticket that arrived by email: a From line proves
		// nothing, so mail is never shown inside an account (account_user_id
		// says whose address it came from, for the admin only).
		user_id: text(),
		profile_id: integer(),
		category: varchar({ length: 50 }).default('other').notNull(),
		message: text().notNull(),
		page_url: varchar({ length: 1000 }),
		// new | reviewed | waiting | resolved | spam
		status: varchar({ length: 50 }).default('new').notNull(),
		admin_note: text(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		merged_into_id: integer(),
		// How it reached us: 'app' (the feedback form) or 'email' (support@).
		// See src/lib/server/support/.
		channel: varchar({ length: 20 }).default('app').notNull(),
		subject: varchar({ length: 500 }),
		// Where an email ticket's answers go, and the name the writer gave.
		contact_email: varchar({ length: 320 }),
		contact_name: varchar({ length: 255 }),
		// The account whose address the mail came from, when there is one.
		account_user_id: text(),
		// The secret in support+<token>@, the Reply-To of every answer, which
		// is how a reply finds its ticket.
		reply_token: varchar({ length: 64 }),
		// The last message either way; the list's order and the clock the
		// retention of email tickets runs on.
		last_message_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('user_feedback_channel_idx').using('btree', table.channel.asc().nullsLast()),
		index('user_feedback_contact_email_idx').using('btree', sql`lower(${table.contact_email})`),
		index('user_feedback_account_user_idx').using('btree', table.account_user_id.asc().nullsLast()),
		index('user_feedback_last_message_idx').using('btree', table.last_message_at.asc().nullsLast()),
		unique('user_feedback_reply_token_key').on(table.reply_token),
		foreignKey({
			columns: [table.account_user_id],
			foreignColumns: [users.id],
			name: 'user_feedback_account_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		index('user_feedback_category_idx').using('btree', table.category.asc().nullsLast()),
		index('user_feedback_date_created_idx').using('btree', table.date_created.asc().nullsLast()),
		index('user_feedback_merged_into_idx').using('btree', table.merged_into_id.asc().nullsLast()),
		index('user_feedback_status_idx').using('btree', table.status.asc().nullsLast()),
		index('user_feedback_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.merged_into_id],
			foreignColumns: [table.id],
			name: 'user_feedback_merged_into_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

export const billing_customers = pgTable(
	'billing_customers',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_customer_id: varchar({ length: 255 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'billing_customers_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		unique('billing_customers_user_id_key').on(table.user_id),
		unique('billing_customers_stripe_customer_id_key').on(table.stripe_customer_id)
	]
);

export const subscriptions = pgTable(
	'subscriptions',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_subscription_id: varchar({ length: 255 }).notNull(),
		stripe_price_id: varchar({ length: 255 }).notNull(),
		plan: varchar({ length: 50 }).notNull(),
		status: varchar({ length: 50 }).default('active').notNull(),
		current_period_start: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}).notNull(),
		current_period_end: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}).notNull(),
		cancel_at_period_end: boolean().default(false).notNull(),
		// A downgrade takes effect at the next renewal: Stripe gets the lower
		// price at once (so that is what it bills next), and these keep the plan
		// the current period was paid for until that period ends. Stripe knows
		// nothing of them, so the sync from Stripe never writes them.
		kept_plan: varchar({ length: 50 }),
		kept_plan_until: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// An upgrade made while a downgrade waits takes the downgrade off first.
		// While that upgrade's payment is still open these remember it: the lower
		// plan it was going to, and the plan the period was paid for. If the
		// payment is left, Stripe drops the upgrade and the downgrade is put back.
		held_downgrade_plan: varchar({ length: 50 }),
		held_downgrade_from: varchar({ length: 50 }),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('subscriptions_status_idx').using('btree', table.status.asc().nullsLast()),
		index('subscriptions_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'subscriptions_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		unique('subscriptions_stripe_subscription_id_key').on(table.stripe_subscription_id)
	]
);

export const credit_purchases = pgTable(
	'credit_purchases',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_payment_intent_id: varchar({ length: 255 }),
		pack_type: varchar({ length: 50 }).notNull(),
		amount_cents: integer().notNull(),
		// The credits this payment put in the wallet. Null on the few rows from
		// before 0115 whose grant left no trace to backfill from.
		credits: integer(),
		// How much of the payment Stripe has since taken back (refunds plus
		// disputes that are open or lost), as last read from Stripe, and the
		// credits removed from the wallet for it. The second can be less than
		// the first is worth: credits already spent are not chased.
		refunded_cents: integer().default(0).notNull(),
		credits_reversed: integer().default(0).notNull(),
		// Same key as credit_balances.period: a date, since periods are anchored
		// on the subscription start, not the calendar month this was sized for.
		period: varchar({ length: 10 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		index('credit_purchases_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		// One row per Stripe payment: the webhook inserts here before crediting,
		// and a redelivered checkout.session.completed hits the conflict instead
		// of crediting the pack twice (it did, measured on the dev sandbox
		// 2026-11-12).
		uniqueIndex('credit_purchases_stripe_payment_intent_id_key').on(table.stripe_payment_intent_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_purchases_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

// A buyer's statement that they withdraw from a purchase inside the 14 days
// EU consumer law gives them, made with the withdrawal button on the billing
// page, and what was done about it. Only plans can be withdrawn from this way.
export const purchase_withdrawals = pgTable(
	'purchase_withdrawals',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased, like the other
		// payment records: the refund it led to has a statutory retention of its
		// own. The name and address below are blanked at that point.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_subscription_id: varchar({ length: 255 }).notNull(),
		plan: varchar({ length: 50 }).notNull(),
		purchased_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		// The statement as the buyer confirmed it: their name, and the address
		// the acknowledgement went to.
		name: varchar({ length: 255 }),
		email: varchar({ length: 255 }),
		submitted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// When the acknowledgement mail went out; null while it has not.
		acknowledged_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// When the subscription was ended in Stripe; null while that is still owed.
		subscription_ended_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// What is owed back, per payment: [{ paymentIntent, invoice, amount,
		// currency }], amounts in the cents of the currency paid in. Null until
		// it could be worked out, an empty list when nothing is owed.
		refund: jsonb(),
		// `open` (refund still owed) | `refunded` | `no_refund` (nothing was owed).
		status: varchar({ length: 20 }).default('open').notNull(),
		refunded_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// When the operator was last reminded of a refund still owed.
		reminded_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('purchase_withdrawals_user_id_idx').on(table.user_id),
		// One withdrawal per purchase: a second click finds the first.
		uniqueIndex('purchase_withdrawals_stripe_subscription_id_key').on(table.stripe_subscription_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'purchase_withdrawals_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

export const usage_counters = pgTable(
	'usage_counters',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		period: varchar({ length: 7 }).notNull(),
		ai_generations: integer().default(0).notNull(),
		ai_followups: integer().default(0).notNull(),
		job_matches: integer().default(0).notNull(),
		scrape_runs: integer().default(0).notNull(),
		pdf_exports: integer().default(0).notNull(),
		resume_parses: integer().default(0).notNull(),
		extra_ai_generations: integer().default(0).notNull(),
		extra_ai_followups: integer().default(0).notNull(),
		extra_job_matches: integer().default(0).notNull(),
		extra_scrape_runs: integer().default(0).notNull()
	},
	(table) => [
		index('usage_counters_period_idx').using('btree', table.period.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'usage_counters_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('usage_counters_user_id_period_key').on(table.user_id, table.period)
	]
);

export const verification_email_addresses = pgTable(
	'verification_email_addresses',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		email_token: varchar({ length: 64 }).notNull(),
		full_address: varchar({ length: 255 }).notNull(),
		is_active: boolean().default(true).notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		last_used_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('verification_email_addresses_email_token_key').using(
			'btree',
			table.email_token.asc().nullsLast()
		),
		uniqueIndex('verification_email_addresses_profile_id_key').using(
			'btree',
			table.profile_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'verification_email_addresses_profile_id_fkey'
		}).onDelete('cascade')
	]
);

export const credit_balances = pgTable(
	'credit_balances',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		period: varchar({ length: 10 }).notNull(),
		credits_used: integer().default(0).notNull(),
		credits_allowance: integer().default(0).notNull(),
		// The plan `credits_allowance` was last worked out for. A different plan
		// in the same period is a plan change, and an upgrade then adds only the
		// share of the difference that the days left pay for. Null on rows from
		// before 0116, whose allowance is read as their plan's.
		allowance_plan: varchar({ length: 50 })
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_balances_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('credit_balances_user_id_period_key').on(table.user_id, table.period)
	]
);

// Purchased credits, one balance per user. They used to sit on the period's
// credit_balances row (`extra_credits`), so the next period, a renewal or a
// plan start, hid what the user had paid for. The period allowance is spent
// first and this only after it; credit_purchases stays the payment record.
export const credit_wallets = pgTable(
	'credit_wallets',
	{
		user_id: text().primaryKey().notNull(),
		balance: integer().default(0).notNull(),
		updated_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_wallets_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		check('credit_wallets_balance_check', sql`${table.balance} >= 0`)
	]
);

export const credit_transactions = pgTable(
	'credit_transactions',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		amount: integer().notNull(),
		balance_after: integer(),
		operation: varchar({ length: 100 }).notNull(),
		description: text(),
		metadata: jsonb(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		index('credit_transactions_operation_idx').using('btree', table.operation.asc().nullsLast()),
		index('credit_transactions_user_id_created_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.created_at.asc().nullsLast()
		),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_transactions_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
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

export const inbound_emails = pgTable(
	'inbound_emails',
	{
		id: serial().primaryKey().notNull(),
		verification_address_id: integer(),
		run_id: integer(),
		from_address: varchar({ length: 255 }).notNull(),
		subject: varchar({ length: 500 }),
		body_text: text(),
		body_html: text(),
		extracted_code: varchar({ length: 50 }),
		extracted_link: varchar({ length: 2000 }),
		status: varchar({ length: 20 }).default('received').notNull(),
		received_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		applied_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		recipient: varchar({ length: 255 }).notNull(),
		handler: varchar({ length: 50 })
	},
	(table) => [
		index('idx_inbound_emails_address').using(
			'btree',
			table.verification_address_id.asc().nullsLast()
		),
		index('idx_inbound_emails_handler').using('btree', table.handler.asc().nullsLast()),
		index('idx_inbound_emails_received').using('btree', table.received_at.asc().nullsLast()),
		index('idx_inbound_emails_run').using('btree', table.run_id.asc().nullsLast()),
		index('idx_inbound_emails_status').using('btree', table.status.asc().nullsLast()),
		foreignKey({
			columns: [table.verification_address_id],
			foreignColumns: [verification_email_addresses.id],
			name: 'inbound_emails_address_fkey'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'inbound_emails_run_fkey'
		}).onDelete('set null')
	]
);

export const sent_emails = pgTable(
	'sent_emails',
	{
		id: serial().primaryKey().notNull(),
		to: varchar({ length: 255 }).notNull(),
		subject: varchar({ length: 500 }).notNull(),
		html: text().notNull(),
		type: varchar({ length: 50 }).notNull(),
		status: varchar({ length: 20 }).default('sent').notNull(),
		error: text(),
		sent_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		user_id: text(),
		metadata: jsonb()
	},
	(table) => [
		index('idx_sent_emails_type').using('btree', table.type.asc().nullsLast()),
		index('idx_sent_emails_status').using('btree', table.status.asc().nullsLast()),
		index('idx_sent_emails_sent_at').using('btree', table.sent_at.asc().nullsLast()),
		index('idx_sent_emails_user').using('btree', table.user_id.asc().nullsLast())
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
 * Cross-user credential sharing. Owner = platform_credentials.user_id;
 * `shared_with` = the user the credential is shared with. Intra-user
 * "sharing" doesn't need a row here — credentials are user-scoped, so all
 * of an owner's profiles see them directly.
 */
export const credential_shares = pgTable(
	'credential_shares',
	{
		id: serial().primaryKey().notNull(),
		platform_credential_id: integer().notNull(),
		shared_with: text().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('credential_shares_credential_user_unique').using(
			'btree',
			table.platform_credential_id.asc().nullsLast(),
			table.shared_with.asc().nullsLast()
		),
		index('idx_credential_shares_shared_with').using('btree', table.shared_with.asc().nullsLast()),
		foreignKey({
			columns: [table.shared_with],
			foreignColumns: [users.id],
			name: 'credential_shares_shared_with_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_credential_id],
			foreignColumns: [platform_credentials.id],
			name: 'credential_shares_platform_credential_id_fkey'
		}).onDelete('cascade')
	]
);

export const device_shares = pgTable(
	'device_shares',
	{
		id: serial().primaryKey().notNull(),
		api_key_id: integer().notNull(),
		shared_with: text().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('device_shares_key_user_unique').using(
			'btree',
			table.api_key_id.asc().nullsLast(),
			table.shared_with.asc().nullsLast()
		),
		index('idx_device_shares_shared_with').using('btree', table.shared_with.asc().nullsLast()),
		foreignKey({
			columns: [table.shared_with],
			foreignColumns: [users.id],
			name: 'device_shares_shared_with_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'device_shares_api_key_id_fkey'
		}).onDelete('cascade')
	]
);

// A shareable demo invite link. One link → one ephemeral demo user, minted on
// first open and resumed on later opens until expiry. The link grants access to
// the creator's devices (demo_link_devices) so scraping works out of the box.
export const demo_links = pgTable(
	'demo_links',
	{
		id: serial().primaryKey().notNull(),
		// Opaque token in the public URL (/demo/<token>).
		token: varchar({ length: 255 }).notNull(),
		// Admin who created the link (and whose devices it shares).
		created_by: text().notNull(),
		// TTL chosen at creation; expires_at is stamped from creation so an unopened
		// link doesn't live forever.
		ttl_seconds: integer().notNull(),
		expires_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		// Per-link scrape-run ceiling; null = no extra cap beyond the plan/device limits.
		max_runs: integer(),
		// active | revoked | expired
		status: varchar({ length: 20 }).default('active').notNull(),
		// The demo user minted for this link; null until first open.
		demo_user_id: text(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('demo_links_token_unique').using('btree', table.token.asc().nullsLast()),
		index('idx_demo_links_created_by').using('btree', table.created_by.asc().nullsLast()),
		index('idx_demo_links_demo_user').using('btree', table.demo_user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.created_by],
			foreignColumns: [users.id],
			name: 'demo_links_created_by_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.demo_user_id],
			foreignColumns: [users.id],
			name: 'demo_links_demo_user_id_fkey'
		}).onDelete('set null')
	]
);

// Which of the creator's devices a demo link grants. On first open, each row
// becomes a device_shares grant for the minted demo user.
export const demo_link_devices = pgTable(
	'demo_link_devices',
	{
		id: serial().primaryKey().notNull(),
		demo_link_id: integer().notNull(),
		api_key_id: integer().notNull()
	},
	(table) => [
		uniqueIndex('demo_link_devices_link_key_unique').using(
			'btree',
			table.demo_link_id.asc().nullsLast(),
			table.api_key_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.demo_link_id],
			foreignColumns: [demo_links.id],
			name: 'demo_link_devices_demo_link_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'demo_link_devices_api_key_id_fkey'
		}).onDelete('cascade')
	]
);

export const feedback_replies = pgTable(
	'feedback_replies',
	{
		id: serial().primaryKey().notNull(),
		feedback_id: integer().notNull(),
		// Null for a message that came in by email (from_address says who).
		user_id: text(),
		is_admin: boolean().default(false).notNull(),
		message: text().notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		// 'app', or 'email': a message that arrived by mail, or an admin answer
		// that was mailed to the ticket's contact.
		channel: varchar({ length: 20 }).default('app').notNull(),
		from_address: varchar({ length: 320 }),
		// For a mailed answer: sent | failed | skipped, and why it failed.
		email_status: varchar({ length: 20 }),
		email_error: text()
	},
	(table) => [
		index('feedback_replies_feedback_idx').using('btree', table.feedback_id.asc().nullsLast()),
		foreignKey({
			columns: [table.feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'feedback_replies_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const user_feedback_subscribers = pgTable(
	'user_feedback_subscribers',
	{
		id: serial().primaryKey().notNull(),
		feedback_id: integer().notNull(),
		user_id: text().notNull(),
		subscribed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('user_feedback_subscribers_unique').using(
			'btree',
			table.feedback_id.asc().nullsLast(),
			table.user_id.asc().nullsLast()
		),
		index('user_feedback_subscribers_user_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'user_feedback_subscribers_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const notifications = pgTable(
	'notifications',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		type: varchar({ length: 50 }).notNull(),
		title: varchar({ length: 200 }).notNull(),
		message: text(),
		link: varchar({ length: 500 }),
		read_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('notifications_user_unread_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.read_at.asc().nullsLast()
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

/** Postgres `tsvector`, which drizzle has no column type for. Only used for
 *  generated full-text columns; nothing reads it back as a value. */
const tsvector = customType<{ data: string }>({
	dataType() {
		return 'tsvector';
	}
});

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
		 *  `we-work-remotely`; the key into the provider registry in cloud's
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

export type ContentEmbeddings = typeof content_embeddings.$inferSelect;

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

// Inferred select types for all application tables
export type ProfileDocumentProjects = typeof profile_document_projects.$inferSelect;
export type ProfileDocumentFiles = typeof profile_document_files.$inferSelect;
export type AiPrompts = typeof ai_prompts.$inferSelect;
export type CollectedData = typeof collected_data.$inferSelect;
export type Config = typeof config.$inferSelect;
export type Education = typeof education.$inferSelect;
export type Highlights = typeof highlights.$inferSelect;
export type MatchConfig = typeof match_config.$inferSelect;
export type JobMatches = typeof job_matches.$inferSelect;
export type JobResources = typeof job_resources.$inferSelect;
export type SearchTaskRuns = typeof search_task_runs.$inferSelect;
export type PlatformProfiles = typeof platform_profiles.$inferSelect;
export type PlatformCredentialsRow = typeof platform_credentials.$inferSelect;
export type Languages = typeof languages.$inferSelect;
export type JobPlatforms = typeof job_platforms.$inferSelect;
export type SearchTaskRunItems = typeof search_task_run_items.$inferSelect;
export type Jobs = typeof jobs.$inferSelect;
export type ProfileTokens = typeof profile_tokens.$inferSelect;
export type ProjectStories = typeof project_stories.$inferSelect;
export type ProfileExports = typeof profile_exports.$inferSelect;
export type References = typeof references.$inferSelect;
export type ScraperLogs = typeof scraper_logs.$inferSelect;
export type ScraperLogSteps = typeof scraper_log_steps.$inferSelect;
export type ProfileVersions = typeof profile_versions.$inferSelect;
export type SideProjectTechnologies = typeof side_project_technologies.$inferSelect;
export type WorkExperienceAchievements = typeof work_experience_achievements.$inferSelect;
export type TechSkillTypes = typeof tech_skill_types.$inferSelect;
export type Sessions = typeof sessions.$inferSelect;
export type Verifications = typeof verifications.$inferSelect;
export type WorkExperienceProjects = typeof work_experience_projects.$inferSelect;
export type WorkExperienceTechnologies = typeof work_experience_technologies.$inferSelect;
export type Users = typeof users.$inferSelect;
export type SideProjects = typeof side_projects.$inferSelect;
export type TechSkillCategories = typeof tech_skill_categories.$inferSelect;
export type WorkExperienceProjectTechnologies =
	typeof work_experience_project_technologies.$inferSelect;
export type TechSkills = typeof tech_skills.$inferSelect;
export type Accounts = typeof accounts.$inferSelect;
export type CheatSheets = typeof cheat_sheets.$inferSelect;
export type ProfileVersionExtensions = typeof profile_version_extensions.$inferSelect;
export type SideProjectAchievements = typeof side_project_achievements.$inferSelect;
export type WorkExperiences = typeof work_experiences.$inferSelect;
export type Applications = typeof applications.$inferSelect;
export type ApiKeys = typeof api_keys.$inferSelect;
export type SearchTasks = typeof search_tasks.$inferSelect;
export type AiChats = typeof ai_chats.$inferSelect;
export type AiGenerations = typeof ai_generations.$inferSelect;
export type SearchTasksJobSites = typeof search_tasks_job_sites.$inferSelect;
export type ScraperAgentIterations = typeof scraper_agent_iterations.$inferSelect;
export type ScraperAgentSessions = typeof scraper_agent_sessions.$inferSelect;
export type ImportLogs = typeof import_logs.$inferSelect;
export type JobStatuses = typeof job_statuses.$inferSelect;
export type Profiles = typeof profiles.$inferSelect;
export type ApplicationLetters = typeof application_letters.$inferSelect;
export type ApplicationQuestions = typeof application_questions.$inferSelect;
export type ApplicationStatusLog = typeof application_status_log.$inferSelect;
export type ApplicationRecords = typeof application_records.$inferSelect;
export type LetterVersions = typeof letter_versions.$inferSelect;
export type QuestionVersions = typeof question_versions.$inferSelect;
export type StoryVersions = typeof story_versions.$inferSelect;
export type CheatSheetVersions = typeof cheat_sheet_versions.$inferSelect;
export type JobMatchHistory = typeof job_match_history.$inferSelect;
export type JobImporters = typeof job_importers.$inferSelect;
export type UserFeedbackFiles = typeof user_feedback_files.$inferSelect;
export type UserFeedback = typeof user_feedback.$inferSelect;
export type BillingCustomers = typeof billing_customers.$inferSelect;
export type Subscriptions = typeof subscriptions.$inferSelect;
export type CreditPurchases = typeof credit_purchases.$inferSelect;
export type UsageCounters = typeof usage_counters.$inferSelect;
export type VerificationEmailAddresses = typeof verification_email_addresses.$inferSelect;
export type CreditBalances = typeof credit_balances.$inferSelect;
export type CreditWallets = typeof credit_wallets.$inferSelect;
export type CreditTransactions = typeof credit_transactions.$inferSelect;
export type Certificates = typeof certificates.$inferSelect;
export type InboundEmails = typeof inbound_emails.$inferSelect;
export type Contacts = typeof contacts.$inferSelect;
export type DeviceShares = typeof device_shares.$inferSelect;
export type DemoLinks = typeof demo_links.$inferSelect;
export type DemoLinkDevices = typeof demo_link_devices.$inferSelect;
export type FeedbackReplies = typeof feedback_replies.$inferSelect;
export type UserFeedbackSubscribers = typeof user_feedback_subscribers.$inferSelect;
export type Notifications = typeof notifications.$inferSelect;
export type Files = typeof files.$inferSelect;
export type SentEmails = typeof sent_emails.$inferSelect;
export type AtsBoards = typeof ats_boards.$inferSelect;
export type AtsPostings = typeof ats_postings.$inferSelect;
export type Places = typeof places.$inferSelect;
export type Posts = typeof posts.$inferSelect;
export type PostVersions = typeof post_versions.$inferSelect;
export type PostReports = typeof post_reports.$inferSelect;
