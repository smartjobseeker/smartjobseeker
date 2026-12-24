/**
 * The four texts an applicant writes with an AI editor, read for an agent.
 *
 * Cover letters, application questions, STAR stories and interview cheat
 * sheets. Four tables, one shape: a row holding the text that counts, and an
 * append-only trail of versions beside it (`entity-versions.ts`). The editor
 * proposes into the trail and the applicant commits from it, which is the
 * property this whole surface is built on — see `text-version-capabilities.ts`.
 * A letter and an answer have marks instead (`$lib/texts/text-marks.ts`): their
 * newest version counts as a draft until the applicant marks one final.
 *
 * ## Why one module for four tables
 *
 * The counterpart to `applications/profile-applications.ts` and
 * `jobs/profile-jobs.ts`: the MCP layer should not be assembling queries of its
 * own. What is new here is that the four kinds are addressed together, because
 * an agent asked to "sharpen the answers on this application" should not have
 * to know that two of them live under /applications, the stories on the roles
 * and projects they are about and the cheat sheets under /profile/cheat-sheets.
 *
 * Each kind still writes its own query rather than being generated from a table
 * binding. `entity-versions.ts` records what generating over Drizzle table
 * objects costs — the generic types do not compose through a runtime binding,
 * so the columns end up `any` — and the four queries differ in more than the
 * table anyway: two are scoped through an application and two carry
 * `profile_id`, the answer column is named `answer` on one and `content` on two,
 * and a story has no single column at all.
 *
 * ## Two ownership rules, not one
 *
 * A story and a cheat sheet carry `profile_id`, so naming one is a WHERE
 * clause. A letter and a question do not: they hang off an application, and the
 * profile is one join away. Both end the same way — a row outside this profile
 * is indistinguishable from one that was never there — which is the rule
 * `mcp/entities.ts` states for jobs and applications.
 *
 * ## What "the text" means here
 *
 * The newest version's content, falling back to the committed column. That is
 * not a choice this module made: it is the rule `application-letter-followup.ts`
 * already revises against, and an agent revising something other than what the
 * app's own editor would revise is a divergence with no upside. `latest_is_current`
 * says whether that text is on the entity yet, which is the fact an agent needs
 * to avoid stacking a second proposal on top of one nobody has looked at. An AI's
 * version that waits on a letter or an answer is left out of that text, and is
 * what makes `latest_is_current` false there.
 */

import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
	application_letters,
	application_records,
	application_questions,
	applications,
	cheat_sheets,
	posts,
	project_stories
} from '#lib/server/db/schema.ts';
import {
	CHEATSHEET_VERSIONS,
	LETTER_VERSIONS,
	POST_VERSIONS,
	QUESTION_VERSIONS,
	STORY_VERSIONS,
	buildConversation,
	summarizeMarks,
	summarizeVersions,
	type VersionBinding,
	type VersionSource,
	type VersionTrailSummary
} from '#lib/server/ai-chat/entity-versions.ts';
import { htmlToMarkdown } from '#lib/utils/html-to-markdown.ts';
import { parseStarMarkdown, serializeStarMarkdown } from '#lib/interview/star.ts';
import { letterHasMarks, type TextStatus, textStatus } from '#lib/texts/text-marks.ts';
import { LETTER_TYPE_LABELS, letterLabel } from '#lib/texts/letter-label.ts';
import { LETTER_ORDER, QUESTION_ORDER } from '#lib/server/texts/text-order.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { sameText } from '#lib/utils/same-text.ts';
import { createPost } from '#lib/server/posts/posts.ts';
import { PLACEHOLDER_TITLES } from './unnamed';
import { storySubjectOptions } from '#lib/server/profile/project-stories.ts';
import { STORY_SUBJECT_KINDS } from '#lib/server/validation/api-schemas.ts';

/** How much of one text comes back in a single read. Same slice as a document. */
export const TEXT_READ_CHARS = 60000;

/**
 * Longest title the three title columns hold, all `varchar(255)`.
 *
 * Here rather than in the capability that refuses it, so the limit sits with the
 * columns it describes. Refused before the insert either way: a driver error is
 * not something an agent can act on.
 */
export const TITLE_MAX = 255;

/**
 * Longest question a create will start, in characters.
 *
 * The column is `text` and holds anything, so this is not a column's limit but
 * a bound on what one question is. The longest of the 71 on the dev database in
 * November 2026 ran to 347 characters, which leaves a real question six times
 * that to spare. What it refuses is a call holding more than a question: a
 * whole form pasted into one row, or the answer sent along with it.
 */
export const QUESTION_MAX = 2000;

export const TEXT_PAGE_DEFAULT = 20;
export const TEXT_PAGE_MAX = 50;

export const TEXT_KIND_NAMES = ['letter', 'question', 'story', 'cheat_sheet', 'post'] as const;
export type TextKind = (typeof TEXT_KIND_NAMES)[number];

/**
 * The kinds an agent may START, as opposed to append a version to.
 *
 * A policy, written out rather than derived from which defs happen to carry a
 * `create`. The question "which of these may something outside the app bring
 * into existence" is a decision, and a decision that reads as a side effect of
 * an implementation detail is one nobody revisits on purpose. The type binds
 * the two, so a kind listed here without a `create` fails to compile.
 *
 * A story and a cheat sheet own nothing but themselves: they hang off the
 * profile, hold prep the applicant writes for their own use, and are deleted
 * with one click from the page they live on.
 *
 * A letter is here for a narrower reason, and was not for one release. It hangs
 * off an application, so it can only be started under one the applicant already
 * made, and what a create decides is its TYPE — a cover letter or an interview
 * cheat sheet — out of the two values the page's own New button offers. The row
 * lands empty, so nothing it produces claims anything about the employer; the
 * words still arrive as a version somebody takes. What it removes is a dead end:
 * an agent asked for a cover letter had nowhere to put one, and the applicant
 * had to go and click New before the work could start.
 *
 * A QUESTION was kept out until 2026-11-03, and not for a technical reason. Its
 * label IS what the employer asked, so starting one asserts that a company said
 * something. That is true, and it is just as true of an activity entry saying
 * what a recruiter told them, or a work experience naming an employer, and
 * neither of those verbs is withheld for it. Everywhere else on this surface the
 * line is "only what the applicant told you", and the contract is what holds
 * it. A question is held to it the same way: its one field is the question as
 * the employer worded it, copied from what the applicant gave the agent or from
 * the posting, and its contract says in as many words not to write one, reword
 * one, or file one the agent expects to come up in an interview. What keeping it
 * out cost was the common case. An applicant with a form in front of them typed
 * every question into the app by hand before an agent could write a word of an
 * answer.
 *
 * A POST (2026-12-01, planning/BLOG.md in sjs-ops) is here on the story's
 * terms: it hangs off the profile, a create lands an empty draft nobody can
 * see, and its words arrive as versions the applicant takes. Publishing it is
 * not on this surface at all: putting writing in front of the public is the
 * applicant's to do, from the post's own page.
 */
export const TEXT_CREATE_KIND_NAMES = [
	'letter',
	'question',
	'story',
	'cheat_sheet',
	'post'
] as const;
export type CreatableTextKind = (typeof TEXT_CREATE_KIND_NAMES)[number];

export function isTextKind(value: unknown): value is TextKind {
	return typeof value === 'string' && (TEXT_KIND_NAMES as readonly string[]).includes(value);
}

/** One row of one kind, in the terms the four have in common. */
interface TextRow {
	id: number;
	/** Names it to a person: the letter type, the question, the story's title. */
	label: string;
	/** The application it belongs to, or null for interview prep. */
	applicationId: number | null;
	/** The text the entity currently holds, before the trail is consulted. */
	committed: string | null;
	/**
	 * What this text is answering, where that is a separate thing from the text.
	 *
	 * Only a question has one, and it is not decoration: an answer read without
	 * its question is a paragraph with no way to tell whether it is any good.
	 */
	prompt?: string | null;
	/** Where a person opens it. */
	path: string;
	/**
	 * Whether its versions are marked final and sent ($lib/texts/text-marks.ts):
	 * an answer and most letters. The text of one follows the marks, so nothing
	 * calls `setText` on it.
	 */
	marks?: boolean;
}

/**
 * What a create decides, for the kinds an agent may start.
 *
 * One value, and never the text. A create that accepted content would walk
 * around the property the version verbs exist to preserve: on a new row the
 * content IS the text, with no version and no diff, so a whole document would
 * land on the record having been read by nobody.
 *
 * Three shapes, because the four creatable kinds are named three different
 * ways. A story and a cheat sheet are named by a subject the applicant
 * supplies, so the field is free text bounded by the column. A letter is named
 * by its TYPE — a cover letter or an interview cheat sheet, the same two values
 * the page's own New button offers — so its field is a choice, and `label` is
 * what the list will call it.
 *
 * A question is named by what the employer asked, so its field is a `prompt`:
 * free text like a title, but copied rather than chosen, which changes two
 * things downstream. It is compared whole for a duplicate, because the list
 * cuts a question at a hundred characters and two that open the same way
 * would read as one. And its bound is what one question runs to rather than a
 * column, because the column has none.
 *
 * A choice can also be `named`, and the letter is: the type alone made two
 * cheat sheets on one application the same row twice, so it carries an optional
 * title that takes over as the label when it is set. Optional rather than
 * required, because the first one of a type needs no name and asking for one
 * would put "Cover letter (1)" in a list that reads perfectly well without it.
 */
export type TextCreateDef = {
	/** Whose row it is: the profile itself, or one application on it. */
	owner: 'profile' | 'application';
	/**
	 * What a create starts, where that is not the kind's own `noun`.
	 *
	 * A question's text is its answer, so to every verb that writes one the kind
	 * is "answer". What a create starts is the question the answer goes under,
	 * and a tool called "Start a new answer" would be describing the version
	 * verb. Absent where the row and its text are one thing.
	 */
	noun?: string;
	/** The wire field carrying that decision. Prefixed, as every field here is. */
	field: string;
	/**
	 * Where a text of this kind belongs, and where a look-alike goes instead.
	 *
	 * Two creates start something the applicant calls a cheat sheet: this
	 * profile's general sheet and a letter of type `cheat_sheet` on one
	 * application. An agent asked for "a cheat sheet for the call with Acme"
	 * reaches for the tool named after the thing, so the sheet landed among the
	 * profile's, the ones meant for every application, more than once.
	 * Said near the top of the contract, on both sides, because that is the part
	 * a model choosing between tools reads.
	 */
	placement?: string;
	/**
	 * An optional link to an entry elsewhere on the profile, for a kind whose
	 * rows can be about one. Absent for a kind with no such link.
	 */
	about?: TextCreateAbout;
	/**
	 * Make the empty row under `ownerId`, and return it as any read would.
	 *
	 * `name` is the second decision a `named` choice carries. Undefined for every
	 * other shape, and null or absent for a row nobody named. `about` is the
	 * entry an `about` kind was linked to, already checked against `options`;
	 * null or absent for a row about nothing in particular.
	 */
	insert(
		ownerId: number,
		value: string,
		name?: string | null,
		about?: TextSubject | null
	): Promise<TextRow>;
	/**
	 * Delete a row `insert` made, for undoing the add that made it.
	 *
	 * The caller checks first that the row is still empty and carries no
	 * versions — see the `revert` in `text-create-capabilities.ts`, which is the
	 * only caller and the place those rules are written down. This is the
	 * statement, not the policy.
	 *
	 * Scoped by owner in the same statement that finds the row, so an id
	 * belonging to somebody else deletes nothing rather than being refused
	 * informatively.
	 */
	remove(id: number, ownerId: number): Promise<void>;
} & (
	| {
			decides: 'title';
			maxLength: number;
			/**
			 * Two titles the contract offers as examples. Per kind, because a shared
			 * pair named a company for the cheat sheet too, which taught the
			 * opposite of where a company's own sheet belongs.
			 */
			examples: readonly [string, string];
	  }
	| { decides: 'prompt'; maxLength: number }
	| {
			decides: 'choice';
			choices: readonly { value: string; label: string }[];
			/**
			 * The optional name this choice may carry, where the choice alone does
			 * not tell two rows apart. Absent for a choice that does.
			 */
			named?: { field: string; maxLength: number };
	  }
);

/** An entry on the profile a text is about: a section name and a row id in it. */
export interface TextSubject {
	kind: string;
	id: number;
}

/**
 * What a new row may say it is about, as a create declares it.
 *
 * A story can be about a role, a project in one, or a side project, and the
 * story page files it there. A story an agent started used to arrive linked to
 * nothing, to be filed by hand. Two fields rather than one per kind, because
 * one per kind made "send at most one" a rule the schema could not state.
 *
 * The kinds are named as `read_profile_section` names its sections, so the id
 * an agent read there is the id it sends here.
 */
export interface TextCreateAbout {
	/**
	 * The wire field naming the section. Absent where there is only one kind it
	 * could be: then `kinds` holds that one, and the id is sent alone. An email
	 * replies to an Activity entry or to nothing, so asking an agent to also say
	 * "activity_entry" would be a field with one right answer and many wrong ones.
	 */
	kindField?: string;
	/** The wire field naming the row in it. */
	idField: string;
	kinds: readonly string[];
	/** The contract's paragraph for the pair. */
	contract: string;
	/**
	 * Where an agent over MCP finds the ids, said after the contract. Absent for
	 * the default: read_profile_section, for the section named in `kindField`.
	 */
	idSource?: string;
	/** Where a refused id was looked for, in a refusal. Default "on this profile". */
	where?: string;
	/**
	 * The values of the create's own field a link may come with, where not all
	 * of them can have one: only an email replies to something. Absent for any.
	 */
	onlyWith?: readonly string[];
	/**
	 * Every entry the row may be about, for this profile and, for an
	 * application-owned kind, this application (`ownerId` is whatever the row
	 * is created under). Read fresh before each validate, which is what makes an
	 * id from elsewhere a refusal.
	 */
	options(profileId: number, ownerId: number): Promise<(TextSubject & { label: string })[]>;
}

export interface TextKindDef {
	kind: TextKind;
	/** Singular, for prose that has to name one. */
	noun: string;
	/** The page family it lives under, named the way the sidebar names it. */
	collection: { name: string; path: string };
	versions: VersionBinding;
	list(profileId: number, opts: { applicationId?: number; limit: number }): Promise<TextRow[]>;
	read(id: number, profileId: number): Promise<TextRow | null>;
	/**
	 * How to start an empty one from outside the app. Absent for a kind that may
	 * not be. Every kind may today; TEXT_CREATE_KIND_NAMES says why each one is
	 * there, and it is the place a kind would be taken out again.
	 *
	 * Optional on the interface and required of every kind the policy lists —
	 * `TEXT_KINDS` is typed so that a name added to TEXT_CREATE_KIND_NAMES
	 * without one fails the type check rather than shipping a tool that throws.
	 */
	create?: TextCreateDef;
	/**
	 * Put a text on the row itself, replacing what it holds.
	 *
	 * The one write here that changes what anybody reads, and the reason it is a
	 * member rather than one update over a binding: what "the text" means is
	 * different per kind. Two keep it in `content`, a question calls it `answer`,
	 * and a story has no single column at all — its markdown fans back out into
	 * the five STAR ones. Touching the profile is per kind too: a story and a
	 * cheat sheet hang off it and invalidate its caches, a letter and an answer
	 * hang off an application and never did.
	 *
	 * Records no version, deliberately. Every caller is committing a string that
	 * is ALREADY in the trail — that is what "use this version" means — and
	 * recording it again would put a second identical entry in the timeline the
	 * applicant chose from. Never for a row with `marks`. The text pages' own `applyVersion` action
	 * (text-page.ts) is the original of that rule and calls this.
	 */
	setText(id: number, profileId: number, content: string | null): Promise<void>;
}

/**
 * A kind that carries a create, which is what TEXT_CREATE_KIND_NAMES lists.
 *
 * The whole of the binding between the policy and the implementation: TEXT_KINDS
 * is typed to hold one of these at every name the policy lists, so adding a name
 * there without writing its create is a type error rather than a tool that
 * throws on its first call.
 */
type CreatableKindDef = TextKindDef & { create: TextCreateDef };

/* ------------------------------------------------------------------ *
 * The four kinds
 * ------------------------------------------------------------------ */

/*
 * The labels and the title-over-type rule live in `#lib/texts/letter-label.ts`,
 * because the pages that list letters need the same answer this module gives an
 * agent, and they cannot import a module that opens a database connection.
 */

/**
 * The types a letter can be, in the order the page's New menu offers them.
 *
 * Read off the labels above rather than listed a second time: what a person
 * picks from and what an agent may start are the same two values, and a third
 * added to one and not the other is a letter the list has no name for.
 */
const LETTER_TYPE_CHOICES = Object.entries(LETTER_TYPE_LABELS).map(([value, label]) => ({
	value,
	label
}));

/**
 * Where a newly created row goes in the applicant's own ordering: last.
 *
 * The two profile-owned creatable kinds are hand-orderable lists, and both API
 * routes that create one compute this the same way. Reproducing it slightly
 * differently here is how an agent's cheat sheet would land somewhere the
 * applicant's own button never puts one. A letter is created with no `sort`,
 * which is its place in date order, so letters never reach this.
 */
async function nextSort(
	table: typeof cheat_sheets | typeof project_stories,
	profileId: number
): Promise<number> {
	const [last] = await db
		.select({ sort: table.sort })
		.from(table)
		.where(eq(table.profile_id, profileId))
		.orderBy(desc(table.sort))
		.limit(1);
	return (last?.sort ?? -1) + 1;
}

/**
 * Trim a question down to something that fits on one line of a list.
 *
 * Exported for the create's duplicate refusal, which quotes the question it ran
 * into the way the list shows it rather than all of it.
 */
export function shorten(text: string | null, max = 100): string {
	const flat = (text ?? '').replace(/\s+/g, ' ').trim();
	if (!flat) return '';
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Two orders, because "the letters" and "the questions" each mean two lists.
 *
 * On one application they mean what the applicant's texts page shows, in its
 * order (LETTER_ORDER and QUESTION_ORDER; see $lib/texts/text-order.ts). Across
 * the whole profile they mean the ones being worked on now, and that order is
 * not one across applications at all: a manual `sort` numbers each
 * application's texts from zero. A page of twenty questions in `sort` order
 * came back holding the oldest on the profile, and a text written a minute ago
 * was not in it.
 *
 * Hoisted: an inline array here becomes a readonly tuple and takes the whole
 * query's inferred return type with it.
 */
const NEWEST_LETTERS = [desc(application_letters.id)];
const NEWEST_QUESTIONS = [desc(application_questions.id)];
const NEWEST_STORIES = [desc(project_stories.id)];
const NEWEST_SHEETS = [desc(cheat_sheets.id)];

const letterKind: CreatableKindDef = {
	kind: 'letter',
	noun: 'letter',
	collection: { name: 'Applications', path: '/applications' },
	versions: LETTER_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db
			.select({
				id: application_letters.id,
				letter_type: application_letters.letter_type,
				title: application_letters.title,
				content: application_letters.content,
				application_id: application_letters.application_id
			})
			.from(application_letters)
			.innerJoin(applications, eq(application_letters.application_id, applications.id))
			.where(
				opts.applicationId
					? and(eq(applications.profile_id, profileId), eq(applications.id, opts.applicationId))
					: eq(applications.profile_id, profileId)
			)
			.orderBy(...(opts.applicationId ? LETTER_ORDER : NEWEST_LETTERS))
			.limit(opts.limit);

		return rows.map((row) => ({
			id: row.id,
			label: letterLabel(row.letter_type, row.title),
			applicationId: row.application_id,
			committed: row.content,
			marks: letterHasMarks(row.letter_type),
			path: `/applications/${row.application_id}/texts/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.application_letters.findFirst({
			where: eq(application_letters.id, id),
			columns: { id: true, letter_type: true, title: true, content: true, application_id: true },
			with: { application: { columns: { id: true, profile_id: true } } }
		});
		if (!row || row.application?.profile_id !== profileId) return null;
		return {
			id: row.id,
			label: letterLabel(row.letter_type, row.title),
			applicationId: row.application_id,
			committed: row.content,
			marks: letterHasMarks(row.letter_type),
			path: `/applications/${row.application_id}/texts/${row.id}`
		};
	},
	/**
	 * The one create whose owner is not the profile: a letter belongs to an
	 * application, so the id it is made under is that application's, and the
	 * capability authorizes it as such.
	 *
	 * The columns are the ones the page's own create writes, so a row started from
	 * here is indistinguishable from one started by the New button. It records no
	 * version: an empty letter has nothing to put in a timeline, and the first
	 * version is the point of the second call.
	 */
	create: {
		owner: 'application',
		field: 'letter_type',
		placement: `A cheat sheet for ONE application is started here, as letter_type
cheat_sheet: prep for an interview, a call or a negotiation with that company,
or anything that names its people, its contract or its role. Not with
add_cheat_sheet, which is for the profile's Cheat Sheets, which serve every
application alike. An email about one application (a reply to a recruiter, a
follow-up after an interview) is started here too, as letter_type email.`,
		decides: 'choice',
		choices: LETTER_TYPE_CHOICES,
		named: { field: 'letter_title', maxLength: TITLE_MAX },
		// An email's reply link (letter-email.ts), so an agent drafting a reply
		// can say which message it answers, the way the editor's "Replying to"
		// does. One kind, so the id is sent alone.
		about: {
			idField: 'reply_to_entry_id',
			kinds: ['activity_entry'],
			where: 'on this application',
			onlyWith: ['email'],
			contract: `- "reply_to_entry_id" is optional, and only for letter_type email: the id of the
  Activity entry the email answers, such as the recruiter's message it replies
  to. The email is then written to answer every question in that entry. Leave it
  out for an email that starts a thread, and for any other letter type.`,
			idSource:
				'"reply_to_entry_id" is an Activity entry\'s id as read_application lists it, the entry_id read_activity_entry takes.',
			options: async (_profileId, applicationId) => {
				const rows = await db.query.application_records.findMany({
					where: eq(application_records.application_id, applicationId),
					columns: { id: true, title: true, event_date: true },
					orderBy: [desc(application_records.event_date), desc(application_records.id)]
				});
				return rows.map((row) => ({
					kind: 'activity_entry',
					id: row.id,
					label: row.event_date ? `${row.event_date} · ${row.title}` : row.title
				}));
			}
		},
		insert: async (applicationId, letterType, title, about) => {
			const named = title?.trim();
			const [row] = await db
				.insert(application_letters)
				.values({
					application_id: applicationId,
					letter_type: letterType,
					title: named || null,
					content: null,
					reply_to_record_id: about?.id ?? null,
					date_created: new Date()
				})
				.returning({
					id: application_letters.id,
					letter_type: application_letters.letter_type,
					title: application_letters.title
				});

			return {
				id: row.id,
				label: letterLabel(row.letter_type, row.title),
				applicationId,
				committed: null,
				path: `/applications/${applicationId}/texts/${row.id}`
			};
		},

		remove: async (id, applicationId) => {
			await db
				.delete(application_letters)
				.where(
					and(eq(application_letters.id, id), eq(application_letters.application_id, applicationId))
				);
		}
	},

	setText: async (id, _profileId, content) => {
		await db
			.update(application_letters)
			.set({ content, date_updated: new Date() })
			.where(eq(application_letters.id, id));
	}
};

const questionKind: CreatableKindDef = {
	kind: 'question',
	noun: 'answer',
	collection: { name: 'Applications', path: '/applications' },
	versions: QUESTION_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db
			.select({
				id: application_questions.id,
				question: application_questions.question,
				answer: application_questions.answer,
				application_id: application_questions.application_id
			})
			.from(application_questions)
			.innerJoin(applications, eq(application_questions.application_id, applications.id))
			.where(
				opts.applicationId
					? and(eq(applications.profile_id, profileId), eq(applications.id, opts.applicationId))
					: eq(applications.profile_id, profileId)
			)
			.orderBy(...(opts.applicationId ? QUESTION_ORDER : NEWEST_QUESTIONS))
			.limit(opts.limit);

		return rows.map((row) => ({
			id: row.id,
			label: shorten(row.question),
			applicationId: row.application_id,
			committed: row.answer,
			prompt: row.question,
			marks: true,
			path: `/applications/${row.application_id}/texts/questions/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.application_questions.findFirst({
			where: eq(application_questions.id, id),
			columns: { id: true, question: true, answer: true, application_id: true },
			with: { application: { columns: { id: true, profile_id: true } } }
		});
		if (!row || row.application?.profile_id !== profileId) return null;
		return {
			id: row.id,
			label: shorten(row.question),
			applicationId: row.application_id,
			committed: row.answer,
			prompt: row.question,
			marks: true,
			path: `/applications/${row.application_id}/texts/questions/${row.id}`
		};
	},
	/**
	 * The question, with no answer under it yet.
	 *
	 * The columns the texts page's own Add Question writes, less the answer. No
	 * `sort`, so it goes in date order, on top, where that button puts one (see
	 * $lib/texts/text-order.ts). The wording is stored as it arrived, trimmed and
	 * nothing more: a question with its parts on separate lines keeps them, since
	 * the answer will be judged against exactly this.
	 */
	create: {
		owner: 'application',
		noun: 'question',
		field: 'question_asked',
		decides: 'prompt',
		maxLength: QUESTION_MAX,
		insert: async (applicationId, question) => {
			const [row] = await db
				.insert(application_questions)
				.values({
					application_id: applicationId,
					question,
					answer: null,
					date_created: new Date()
				})
				.returning({ id: application_questions.id, question: application_questions.question });

			return {
				id: row.id,
				label: shorten(row.question),
				applicationId,
				committed: null,
				prompt: row.question,
				path: `/applications/${applicationId}/texts/questions/${row.id}`
			};
		},

		remove: async (id, applicationId) => {
			await db
				.delete(application_questions)
				.where(
					and(
						eq(application_questions.id, id),
						eq(application_questions.application_id, applicationId)
					)
				);
		}
	},

	setText: async (id, _profileId, content) => {
		await db
			.update(application_questions)
			.set({ answer: content, date_updated: new Date() })
			.where(eq(application_questions.id, id));
	}
};

/**
 * A story's committed text is assembled, not stored.
 *
 * `project_stories` keeps the five STAR sections in their own columns and the
 * trail carries one canonical markdown document per version, so the comparison
 * "is the newest version what the story says" only means anything through
 * `serializeStarMarkdown`. See $lib/interview/star.
 */
const storyKind: CreatableKindDef = {
	kind: 'story',
	noun: 'story',
	// No page lists every story: each shows on the role or project it is about,
	// and the Experience list holds the ones about nothing. Experience is where
	// both start, so it is what "their … page" names.
	collection: { name: 'Experience', path: '/profile/work-experience' },
	versions: STORY_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.project_stories.findMany({
			where: eq(project_stories.profile_id, profileId),
			columns: {
				id: true,
				title: true,
				situation: true,
				task: true,
				action: true,
				result: true,
				reflection: true
			},
			orderBy: NEWEST_STORIES,
			limit: opts.limit
		});
		return rows.map((row) => ({
			id: row.id,
			label: row.title || 'Untitled story',
			applicationId: null,
			committed: serializeStarMarkdown(row) || null,
			path: `/profile/stories/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.project_stories.findFirst({
			where: and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)),
			columns: {
				id: true,
				title: true,
				situation: true,
				task: true,
				action: true,
				result: true,
				reflection: true
			}
		});
		if (!row) return null;
		return {
			id: row.id,
			label: row.title || 'Untitled story',
			applicationId: null,
			committed: serializeStarMarkdown(row) || null,
			path: `/profile/stories/${row.id}`
		};
	},
	create: {
		owner: 'profile',
		field: 'story_title',
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['Scaling the billing service', 'Leading a team through a reorg'],
		about: {
			kindField: 'story_about_kind',
			idField: 'story_about_id',
			kinds: STORY_SUBJECT_KINDS,
			contract: `- "story_about_kind" and "story_about_id" are optional, and say what the story
  is about: one of their roles ("work_experience"), a project in a role
  ("work_experience_project") or a side project ("side_project"), by its id.
  Send both or neither. Leave them out for a story not tied to one of these.`,
			options: storySubjectOptions
		},
		insert: async (profileId, title, _name, about) => {
			const [row] = await db
				.insert(project_stories)
				.values({
					title,
					work_experience_id: about?.kind === 'work_experience' ? about.id : null,
					work_experience_project_id: about?.kind === 'work_experience_project' ? about.id : null,
					side_project_id: about?.kind === 'side_project' ? about.id : null,
					profile_id: profileId,
					sort: await nextSort(project_stories, profileId),
					date_created: new Date()
				})
				.returning({ id: project_stories.id, title: project_stories.title });

			await touchProfile(profileId, { printed: false });

			return {
				id: row.id,
				label: row.title || 'Untitled story',
				applicationId: null,
				// Every STAR section is empty, so there is nothing to serialize. Null
				// rather than "" for the same reason the reads use it: it is what an
				// unwritten text holds, and `currentText` compares against it.
				committed: null,
				path: `/profile/stories/${row.id}`
			};
		},

		remove: async (id, profileId) => {
			await db
				.delete(project_stories)
				.where(and(eq(project_stories.id, id), eq(project_stories.profile_id, profileId)));

			await touchProfile(profileId, { printed: false });
		}
	},

	setText: async (id, profileId, content) => {
		// The one kind with no column to write. Parsed back into its five, which is
		// the exact inverse of the `serializeStarMarkdown` its reads go out through
		// — so a version committed here round-trips to the text it was taken from.
		const star = parseStarMarkdown(content);
		await db
			.update(project_stories)
			.set({
				situation: star.situation,
				task: star.task,
				action: star.action,
				result: star.result,
				reflection: star.reflection,
				date_updated: new Date()
			})
			.where(eq(project_stories.id, id));

		await touchProfile(profileId, { printed: false });
	}
};

/** A sheet from the old rich-text editor is HTML; its versions and every reader are Markdown. */
const sheetText = (content: string | null) => htmlToMarkdown(content) || null;

const cheatSheetKind: CreatableKindDef = {
	kind: 'cheat_sheet',
	noun: 'cheat sheet',
	collection: { name: 'Cheat Sheets', path: '/profile/cheat-sheets' },
	versions: CHEATSHEET_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.cheat_sheets.findMany({
			where: eq(cheat_sheets.profile_id, profileId),
			columns: { id: true, title: true, content: true },
			orderBy: NEWEST_SHEETS,
			limit: opts.limit
		});
		return rows.map((row) => ({
			id: row.id,
			label: row.title || 'Untitled cheat sheet',
			applicationId: null,
			committed: sheetText(row.content),
			path: `/profile/cheat-sheets/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.cheat_sheets.findFirst({
			where: and(eq(cheat_sheets.id, id), eq(cheat_sheets.profile_id, profileId)),
			columns: { id: true, title: true, content: true }
		});
		if (!row) return null;
		return {
			id: row.id,
			label: row.title || 'Untitled cheat sheet',
			applicationId: null,
			committed: sheetText(row.content),
			path: `/profile/cheat-sheets/${row.id}`
		};
	},
	create: {
		owner: 'profile',
		field: 'cheat_sheet_title',
		placement: `Only for a cheat sheet that serves more than one application: general
prep that holds whichever company is asking. A cheat sheet for one
application (an interview, a call or a negotiation with one company, or
anything naming its people, its contract or its role) goes ON that
application instead: add_letter with its application_id and letter_type
cheat_sheet. If the applicant names a company, an application or a meeting
with one, it is that kind.`,
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['Freelance vs. permanent', 'Strengths and weaknesses'],
		insert: async (profileId, title) => {
			const [row] = await db
				.insert(cheat_sheets)
				.values({
					title,
					content: null,
					profile_id: profileId,
					sort: await nextSort(cheat_sheets, profileId),
					date_created: new Date()
				})
				.returning({ id: cheat_sheets.id, title: cheat_sheets.title });

			await touchProfile(profileId, { printed: false });

			return {
				id: row.id,
				label: row.title || 'Untitled cheat sheet',
				applicationId: null,
				committed: null,
				path: `/profile/cheat-sheets/${row.id}`
			};
		},

		remove: async (id, profileId) => {
			await db
				.delete(cheat_sheets)
				.where(and(eq(cheat_sheets.id, id), eq(cheat_sheets.profile_id, profileId)));

			await touchProfile(profileId, { printed: false });
		}
	},

	setText: async (id, profileId, content) => {
		await db
			.update(cheat_sheets)
			.set({ content, date_updated: new Date() })
			.where(eq(cheat_sheets.id, id));

		await touchProfile(profileId, { printed: false });
	}
};

const NEWEST_POSTS = [desc(posts.id)];

function postRow(row: { id: number; title: string; content: string | null; status: string }) {
	return {
		id: row.id,
		// The status rides on the label: an agent asked about "my blog" needs to
		// tell a published post from a draft without a second read.
		label: row.status === 'published' ? row.title : `${row.title} (${row.status})`,
		applicationId: null,
		committed: row.content,
		path: `/profile/posts/${row.id}`
	};
}

const postKind: CreatableKindDef = {
	kind: 'post',
	noun: 'post',
	collection: { name: 'Posts', path: '/profile/posts' },
	versions: POST_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.posts.findMany({
			where: eq(posts.profile_id, profileId),
			columns: { id: true, title: true, content: true, status: true },
			orderBy: NEWEST_POSTS,
			limit: opts.limit
		});
		return rows.map(postRow);
	},
	read: async (id, profileId) => {
		const row = await db.query.posts.findFirst({
			where: and(eq(posts.id, id), eq(posts.profile_id, profileId)),
			columns: { id: true, title: true, content: true, status: true }
		});
		return row ? postRow(row) : null;
	},
	create: {
		owner: 'profile',
		field: 'post_title',
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['What a golden set taught me', 'Why I left a stable job'],
		insert: async (profileId, title) => {
			// The posts module makes the address and checks the title; a draft
			// starts empty like every create here.
			const row = await createPost({ profileId, title });
			return postRow(row);
		},
		remove: async (id, profileId) => {
			await db.delete(posts).where(and(eq(posts.id, id), eq(posts.profile_id, profileId)));
			await touchProfile(profileId, { printed: false });
		}
	},
	setText: async (id, profileId, content) => {
		await db
			.update(posts)
			.set({ content, date_updated: new Date() })
			.where(and(eq(posts.id, id), eq(posts.profile_id, profileId)));
		await touchProfile(profileId, { printed: false });
	}
};

export const TEXT_KINDS: Record<TextKind, TextKindDef> &
	Record<CreatableTextKind, CreatableKindDef> = {
	letter: letterKind,
	question: questionKind,
	story: storyKind,
	cheat_sheet: cheatSheetKind,
	post: postKind
};

const TEXT_TABLES = {
	letter: application_letters,
	question: application_questions,
	story: project_stories,
	cheat_sheet: cheat_sheets,
	post: posts
};

/** The kinds a New button starts under a placeholder, for the AI to name with the first draft. */
const NAMED_KINDS = { story: project_stories, cheat_sheet: cheat_sheets, post: posts };
export type NamedTextKind = keyof typeof NAMED_KINDS;
export const isNamedKind = (kind: TextKind): kind is NamedTextKind => kind in NAMED_KINDS;

/** Give a text this title when it has none yet; a title the user gave it stays. */
export async function nameUnnamedText(
	kind: NamedTextKind,
	id: number,
	title: string
): Promise<void> {
	const table = NAMED_KINDS[kind];
	await db
		.update(table)
		.set({ title: title.slice(0, TITLE_MAX) })
		.where(
			and(
				eq(table.id, id),
				inArray(sql`lower(trim(coalesce(${table.title}, '')))`, PLACEHOLDER_TITLES)
			)
		);
}

/**
 * Point a text at the AI thread its own editor follows up on, or at none.
 * `onlyIfNone` leaves a thread it already has.
 */
export async function setTextThread(
	kind: TextKind,
	id: number,
	aiChatId: number | null,
	{ onlyIfNone = false } = {}
): Promise<void> {
	const table = TEXT_TABLES[kind];
	await db
		.update(table)
		.set({ ai_chat_id: aiChatId })
		.where(onlyIfNone ? and(eq(table.id, id), isNull(table.ai_chat_id)) : eq(table.id, id));
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

export interface ProfileTextSummary {
	kind: TextKind;
	id: number;
	label: string;
	application_id: number | null;
	/** The question, for a kind that has one separately from its text. */
	prompt: string | null;
	/** Length of the text as it stands, which is the trail's newest or the column. */
	chars: number;
	versions: number;
	latest_version_id: number | null;
	latest_version_source: VersionSource | null;
	/**
	 * Whether the newest version is the text the entity actually holds.
	 *
	 * False means a version is sitting in the trail that the applicant has not
	 * taken — usually the last thing the editor or an agent proposed. Read it
	 * before proposing another: stacking a second rewrite on an unread one is
	 * how a timeline becomes a queue nobody works through.
	 */
	latest_is_current: boolean;
	/**
	 * Whether that newest version is an AI's or a connected app's, on a letter or an
	 * answer, and waits for the applicant to use it. `chars` and `text` are not it.
	 */
	waiting: boolean;
	/**
	 * Where a letter or an answer stands: its newest version is a draft, or one
	 * is marked final or sent and is the text. Null for the kinds without marks.
	 */
	status: TextStatus | null;
	/** Where a person opens it. */
	path: string;
}

export interface ProfileTextDetail extends ProfileTextSummary {
	/** The text as an editor would revise it: newest version not waiting, else the column. */
	text: string;
	offset: number;
	returned_chars: number;
	more: boolean;
	/** The trail, oldest first. Content is summarised by length, never inlined. */
	trail: {
		version_id: number;
		source: VersionSource;
		chars: number;
		/** What the AI said about that turn, where it said anything. */
		feedback: string | null;
		/** What the applicant asked for, where they typed it themselves. */
		request: string | null;
		at: string | null;
		/** Marked final by the applicant, and the day it was sent; letters and answers. */
		final?: boolean;
		sent_on?: string | null;
		/** An AI or a connected app wrote it, and the applicant has not used it. */
		waiting?: boolean;
	}[];
}

/** The text an editor would revise, and whether it is on the entity yet. */
function currentText(
	row: TextRow,
	trail: Pick<VersionTrailSummary, 'latest' | 'waiting'> | undefined
): { text: string; latestIsCurrent: boolean } {
	const committed = row.committed ?? '';
	const taken = !trail?.waiting;
	const newest = trail?.latest?.content ?? '';
	// A version carrying no content is an advice turn: it changed nothing, so
	// what the entity holds is still current.
	if (!newest) return { text: committed, latestIsCurrent: taken };
	return { text: newest, latestIsCurrent: taken && sameText(newest, committed) };
}

async function summarize(def: TextKindDef, rows: TextRow[]): Promise<ProfileTextSummary[]> {
	const ids = rows.map((row) => row.id);
	const [trails, marks] = await Promise.all([
		summarizeVersions(def.versions, ids),
		summarizeMarks(def.versions, ids)
	]);

	return rows.map((row) => {
		const trail = trails.get(row.id);
		const { text, latestIsCurrent } = currentText(row, trail);
		const newest = trail?.waiting ?? trail?.latest;
		return {
			kind: def.kind,
			id: row.id,
			label: row.label,
			application_id: row.applicationId,
			prompt: row.prompt ?? null,
			chars: text.length,
			versions: trail?.count ?? 0,
			latest_version_id: newest?.id ?? null,
			latest_version_source: newest?.source ?? null,
			waiting: !!trail?.waiting,
			latest_is_current: latestIsCurrent,
			status: row.marks ? textStatus(row.committed, marks.get(row.id) ?? []) : null,
			path: row.path
		};
	});
}

/**
 * Every text this profile has, or every one on one application.
 *
 * The limit is per kind rather than over the whole list: an applicant with
 * forty stories should not push their two cover letters off the end of a call
 * that asked for both.
 */
export async function listProfileTexts(
	profileId: number,
	opts: { kind?: TextKind; applicationId?: number; limit?: number } = {}
): Promise<ProfileTextSummary[]> {
	const limit = Math.min(Math.max(opts.limit ?? TEXT_PAGE_DEFAULT, 1), TEXT_PAGE_MAX);
	const kinds = opts.kind ? [TEXT_KINDS[opts.kind]] : TEXT_KIND_NAMES.map((k) => TEXT_KINDS[k]);

	// An application id names letters and questions; the other two hang off the
	// profile and have nothing to filter by it. Returning every story on the
	// profile for a call scoped to one application would answer a question
	// nobody asked, so those kinds drop out instead.
	const wanted = opts.applicationId
		? kinds.filter((def) => def.kind === 'letter' || def.kind === 'question')
		: kinds;

	const perKind = await Promise.all(
		wanted.map(async (def) =>
			summarize(def, await def.list(profileId, { applicationId: opts.applicationId, limit }))
		)
	);

	return perKind.flat();
}

export async function readProfileText(
	kind: TextKind,
	id: number,
	profileId: number,
	opts: { offset?: number; maxChars?: number } = {}
): Promise<ProfileTextDetail | null> {
	const def = TEXT_KINDS[kind];
	const row = await def.read(id, profileId);
	if (!row) return null;

	const [[summary], conversation, trails] = await Promise.all([
		summarize(def, [row]),
		buildConversation(def.versions, id),
		summarizeVersions(def.versions, [id])
	]);
	const { text } = currentText(row, trails.get(id));

	const offset = Math.max(opts.offset ?? 0, 0);
	// A smaller slice for a reader with less room, which the chat is (mcp/call.ts
	// ReadActor.sliceChars); the server's size otherwise.
	const slice = text.slice(offset, offset + (opts.maxChars ?? TEXT_READ_CHARS));

	return {
		...summary,
		text: slice,
		offset,
		returned_chars: slice.length,
		more: offset + slice.length < text.length,
		trail: conversation.map((entry) => ({
			version_id: entry.versionId,
			source: entry.type,
			chars: entry.content?.length ?? 0,
			feedback: entry.aiFeedback ?? null,
			request: entry.userRequest ?? null,
			at: entry.date ? entry.date.toISOString() : null,
			...(entry.final ? { final: true } : {}),
			...(entry.sentOn ? { sent_on: entry.sentOn } : {}),
			...(entry.waiting && !entry.final && !entry.sentOn ? { waiting: true } : {})
		}))
	};
}

/**
 * One kind's trail shapes, so a caller does not need to know its binding.
 *
 * The bindings are an implementation detail of which table holds which
 * versions; a capability asking "how many versions does letter 12 have" should
 * name the kind and nothing else.
 */
export function summarizeTextVersions(
	kind: TextKind,
	entityIds: number[]
): Promise<Map<number, VersionTrailSummary>> {
	return summarizeVersions(TEXT_KINDS[kind].versions, entityIds);
}

/** The row a write names, for the capabilities. Null when it is not theirs. */
export function readOwnedText(
	kind: TextKind,
	id: number,
	profileId: number
): Promise<TextRow | null> {
	return TEXT_KINDS[kind].read(id, profileId);
}

export type { TextRow };
