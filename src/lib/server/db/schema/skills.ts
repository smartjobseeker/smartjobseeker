/**
 * A profile's skills, and the vocabulary they are matched through.
 */
import {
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
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { profiles } from './profile';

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

export type TechSkillTypes = typeof tech_skill_types.$inferSelect;

export type TechSkillCategories = typeof tech_skill_categories.$inferSelect;

export type TechSkills = typeof tech_skills.$inferSelect;
