/**
 * What a profile section is, to everything that handles sections alike.
 */
import { z } from 'zod';
import type { SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';

export type ProfileResourceName =
	| 'work_experience'
	| 'work_experience_achievement'
	| 'work_experience_project'
	| 'work_experience_technology'
	| 'work_experience_project_technology'
	| 'education'
	| 'side_project'
	| 'side_project_achievement'
	| 'side_project_technology'
	| 'language'
	| 'reference'
	| 'certificate'
	| 'certificate_skill'
	| 'highlight'
	| 'skill'
	| 'skill_category';

/**
 * The columns every section shares, which is what lets one write path serve all
 * nine. Structural rather than a union of the nine table types: Drizzle infers
 * its insert and update value types from the table it is given, and a union
 * would make every write demand the intersection of nine different row shapes.
 *
 * `profile_id` is deliberately NOT here. Eight sections have it and `tech_skills`
 * does not — it carries `category_id` and reaches the profile through that — so
 * the owning column is named by `ResourceOwner` instead. Declaring it here would
 * have been a structural type that one member could not satisfy, which is the
 * point at which a shared layer starts growing exceptions.
 */
export interface SectionTable extends PgTable {
	id: PgColumn;
	/**
	 * Optional, because three of the child collections do not have it.
	 *
	 * Not a gap worth closing with a migration: `status` filters nothing
	 * anywhere (see HIDEABLE_RESOURCES), so the three tables without it are the
	 * ones that never grew a column nothing reads. Declaring it required here
	 * would have meant adding dead columns to make a structural type fit.
	 */
	status?: PgColumn;
	sort: PgColumn;
	date_created: PgColumn;
	date_updated: PgColumn;
}

/**
 * A row as this layer needs to see it, whatever else the section carries.
 *
 * `profile_id` is optional for the same reason it is absent above. A
 * parent-owned row genuinely has no such column; what it has instead is the
 * parent's name, which `readOwnedRows` attaches under the resource's declared
 * `nameField` so that everything reading a row by field name — the assistant's
 * current values, the MCP read tool, a proposal card — sees the parent the same
 * way it sees any other value.
 */
export interface SectionRow {
	id: number;
	profile_id?: number;
	sort: number | null;
	status: string | null;
	[column: string]: unknown;
}

/**
 * How a section's rows reach the profile that owns them.
 *
 * Eight sections carry `profile_id` and are owned outright. Skills are owned
 * through their category, and that one indirection is the whole of what made
 * them "the odd section": every ownership check, every list read, every create
 * and every reorder has to go one row further to find out whose the row is.
 * Written down once here, the write layer asks the declaration rather than
 * assuming a column, and no caller has to know which kind it is holding.
 *
 * A parent is a section in its own right — `skill_category` is declared below
 * with its own verbs — so nothing about this makes a child row reachable
 * without its parent being reachable too.
 *
 * A parent may itself be parent-owned, and one is: a project technology hangs
 * off a project, which hangs off a role. `ownedRows` used to refuse that outright
 * and now recurses, which is fewer lines than the refusal was — the recursion
 * was already there in `ownerOf`, and the SQL is one more nested subquery. The
 * chain must still terminate at a profile-owned section; `write.ts` bounds the
 * depth so a declaration that pointed a section at itself fails loudly rather
 * than hanging.
 */
export type ResourceOwner =
	| {
			via: 'profile';
			/** The `profile_id` column on this section's own table. */
			column: PgColumn;
	  }
	| {
			via: 'parent';
			/** The section holding the parent row. */
			parent: ProfileResourceName;
			/** The foreign key on this section's table, for a WHERE or a JOIN. */
			column: PgColumn;
			/**
			 * The same foreign key as a property name, for reading it off a row and
			 * for writing it in an insert.
			 *
			 * Spelled out rather than taken from `column.name`, which is the name in
			 * the DATABASE: the two agree today and Drizzle does not require them
			 * to, so a column declared `integer('cat_id')` would have made every
			 * read here quietly return undefined. `via: 'profile'` needs no
			 * equivalent — carrying `profile_id` is what that branch means.
			 */
			key: string;
			/**
			 * The declared field that names the parent, rather than pointing at it.
			 *
			 * A caller says `category: 'Backend'`, never `category_id: 7`. An id is
			 * not something a person types or a model can produce without a lookup it
			 * has no reason to have made, and a wrong id is a write into someone
			 * else's shape of the profile — where a wrong NAME is a refusal that
			 * names the categories that do exist. The write layer resolves it
			 * against the actor's own parent rows, which is also where the
			 * ownership check on the parent happens.
			 */
			nameField: string;
	  };

/**
 * Where a newly-created row lands.
 *
 * Not a detail — it is the difference between two list behaviours the applicant
 * can see. `append` puts the row at the end of a hand-ordered list.
 * `unsorted` leaves `sort` null so the row slots into date order, which is what
 * work experience and side projects default to; an explicit reorder is what
 * switches those lists to manual mode, and creating a row must not do it by
 * accident.
 */
export type NewRowPlacement = 'append' | 'unsorted';

/** Everything true of one writable column. */
export interface FieldSpec {
	kind: FieldKind;
	/**
	 * One short line saying what this column holds, for the assistant's
	 * contract. Omit where the column name already says it — a note that
	 * restates the name is worse than none, because it spends prompt budget
	 * teaching the model something it already knew.
	 */
	note?: string;
	/**
	 * The only values this column may hold. Spelled out in the contract *and*
	 * enforced on write: a declared vocabulary that nothing checks is a lie the
	 * next reader believes.
	 */
	allowed?: string[];
	/**
	 * Keep this column away from the assistant, with the reason.
	 *
	 * Not the same question as whether a person may edit it. These are the
	 * fields whose wrong value is *silent* — a version slug that matches no
	 * version doesn't error, it just stops the item appearing on any document,
	 * and the applicant finds out from a resume that is missing a job.
	 */
	notForAssistant?: string;
}

export interface ProfileResource {
	/** The rows' table. */
	table: SectionTable;
	/** Which profile a row belongs to, and how you find out. See `ResourceOwner`. */
	owner: ResourceOwner;
	/**
	 * What the section is called, plural, as a person would say it.
	 *
	 * Distinct from `page.name` because two sections share a page: skills and
	 * skill categories are both edited on the page the navigation calls "Skills",
	 * and a manifest listing "Skills" twice tells the applicant nothing. For the
	 * other seven this is the page's name, said again — worth the repetition,
	 * because the alternative is a default that a reader has to know about to
	 * predict what any given section is called.
	 */
	title: string;
	/** Singular and lowercase — it goes straight into "… not found" messages. */
	label: string;
	/**
	 * Where a person edits this section, named the way the page names itself.
	 *
	 * Part of the declaration rather than a table beside it because two things
	 * need it and would otherwise each keep their own copy: the route scopes,
	 * which decide where the assistant may propose an edit, and the manifest,
	 * which tells the applicant where to go for the sections it cannot reach
	 * from here. A wrong answer to the second is worse than no answer — it sends
	 * them to a page that does not hold the thing.
	 */
	page: {
		/** Route path of the list, normalized (no `(group)` segments). */
		path: string;
		/** As the navigation labels it. */
		name: string;
	};
	/**
	 * The row's own page, for the sections that have one. Its absence is what
	 * says the section is edited inline on its list, which is why those (languages,
	 * highlights, skills) are the ones the assistant reaches by naming a row
	 * rather than by URL.
	 */
	detailPath?: (id: number) => string;
	/**
	 * The row's own page, for a section whose rows have one under their
	 * parent's. A role project is at /profile/work-experience/{role}/projects/{id},
	 * and only the row knows its role, so this takes both ids.
	 *
	 * Not `detailPath`, which also opens a chat scope at the list's path plus
	 * `[id]`: declared on a project, that would be the role's own route, and the
	 * project's scope would replace the role's there.
	 */
	nestedPath?: (parentId: number, id: number) => string;
	/**
	 * What a person calls this section when they are not reading the navigation.
	 *
	 * Used only by `profile-matching.ts`, to decide whether a message is about a
	 * section the current page does not offer. `page.name` and `label` are terms
	 * already and are not repeated here.
	 *
	 * Conservative on purpose, and the bar is this app's vocabulary rather than
	 * English: an alias earns its place only if it means this section and nothing
	 * else *here*. "job" is the clearest exclusion — it means a posting far more
	 * often than a past role, and it appears in nearly every turn on a job page,
	 * so it would load the work-history capabilities on every one of them.
	 * Multi-word phrases are safer than single nouns for the same reason, and
	 * plurals are matched automatically rather than listed.
	 */
	aliases?: string[];
	/** Names one row on a proposal card and in a prompt. */
	rowLabel(row: SectionRow): string;
	/**
	 * The row's own name, for a list that has already said which parent it is
	 * under.
	 *
	 * Only parent-owned sections need it, and only because their `rowLabel` names
	 * the parent to stay unique: an inventory printed by group would otherwise
	 * read "Backend: Python — Backend, Django — Backend". Defaults to `rowLabel`,
	 * which is right for every section whose label stands alone.
	 */
	shortLabel?(row: SectionRow): string;
	/**
	 * Why naming one of this section's rows is not, on its own, evidence that a
	 * message is about the profile — with the reason, since this switches off a
	 * whole tier of matching for the section.
	 *
	 * `profile-matching.ts` has a second tier for messages that name a row and no
	 * section ("make my Spanish conversational"). It works because a language, a
	 * referee or a certificate appears in a sentence only when the applicant is
	 * talking about their own. A skill is the opposite: "React" and "Postgres"
	 * are this app's ordinary vocabulary, in every job description it reads and
	 * most of the questions asked about one, so matching on them would load the
	 * skills capabilities on turns that were never about the profile — and spend
	 * a section's worth of prompt on each.
	 */
	rowNamesAreAmbiguous?: string;
	/**
	 * The columns a caller may write, described once each.
	 *
	 * One declaration drives the coercion, the allow-list, the assistant's
	 * contract prose and the wire schema, so those cannot drift apart the way
	 * `buildUpdateData`'s allow-list drifted from the zod schema beside it. That
	 * is also why a field is a spec rather than a bare kind: the moment a second
	 * map keyed by field name exists — notes here, exclusions there — it starts
	 * disagreeing with this one, which is the disease this whole layer treats.
	 */
	fields: Record<string, FieldSpec>;
	/**
	 * Fields that may not be empty: the row's identity, the thing every list
	 * renders. Required on create, and rejected if an update tries to clear one.
	 * An update that simply omits them is fine — that is a partial patch, not a
	 * deletion.
	 */
	required: string[];
	/** Columns set on insert that no caller supplies. */
	insertDefaults: Record<string, unknown>;
	/**
	 * A new row is written off the CV and resume (`!resume` + `!cv`) unless the
	 * caller's tags already name either. The applicant turns on the ones they
	 * want, which for a role's project is a choice per project rather than
	 * every project they ever add (planning/PROJECT-SUMMARIES.md).
	 */
	startsOffDocuments?: boolean;
	/**
	 * Editable columns the database refuses null for. Clearing one writes an
	 * empty string instead.
	 *
	 * Five of work experience's text columns are `NOT NULL` with no default —
	 * a historical shape rather than a decision anything relies on. The form
	 * actions wrote `''` into them and the REST layer wrote null, so emptying
	 * the location box on the detail page raised a constraint violation while
	 * clearing the same box on the create form did not. Declared rather than
	 * fixed in the schema: a migration relaxing five columns is a change to what
	 * every reader of them may assume, and that is not this phase's to make.
	 */
	notNullColumns: string[];
	newRowPlacement: NewRowPlacement;
	/** How the section's list reads, so append placement and reorder agree with the page. */
	orderBy: SQL[];
	/**
	 * Validates a partial patch. Runs before anything is coerced or written.
	 *
	 * An object schema specifically, not any zod type: a patch is a set of named
	 * fields, and declaring the shape is what lets a check confirm that every
	 * field this resource says it can write is one the schema will let through.
	 * A field missing from the schema is stripped before the coercion sees it —
	 * writable in name only.
	 */
	schema: z.ZodObject<z.ZodRawShape>;
	/**
	 * Columns holding the id of a `files` row this row owns, which goes when the
	 * row does: `deleteRow` reaps them, keeping any file something else still
	 * references.
	 *
	 * Never among `fields`, and a test holds that. A caller able to write a file
	 * id could point their own row at anybody's file and read it back through the
	 * row's download route, so only that route's upload ever sets one.
	 */
	ownedFiles?: string[];
	/**
	 * What else goes when this section's entry is hidden, where that is more than
	 * the entry.
	 *
	 * Hiding a skill category takes its skills off the document with it — both
	 * renderers drop a group whose heading is filtered out — and someone
	 * accepting a card that says "hide this category" is entitled to be told
	 * that before they click rather than after.
	 */
	hideNote?: string;
	/**
	 * What this section's rows are called in `profile_translations`, for the
	 * sections whose text also prints in another language.
	 *
	 * The overlay has its own vocabulary (see `TRANSLATABLE_FIELDS` in
	 * `#lib/resume-translations.ts`), and it is persisted, so it cannot simply be
	 * renamed to match: a skill group's translations are stored under
	 * `tech_skill_category`, after its table, where this layer calls the section
	 * `skill_category`. Which of a section's columns are translatable is that
	 * vocabulary's answer, not this declaration's — naming the entity is the one
	 * fact the two need to share.
	 *
	 * Absent means nothing in the section is translated, which is most of them:
	 * a certificate or a technology is called the same thing in every language.
	 *
	 * A new one needs the delete trigger that clears a deleted row's
	 * translations (see `profile_version_overrides` in schema.ts), on this
	 * section's table; `entity-sidecars.test.ts` fails until it has one.
	 */
	translationEntity?: string;
}
