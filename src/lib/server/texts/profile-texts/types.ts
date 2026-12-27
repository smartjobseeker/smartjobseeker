/**
 * The kinds of text, and what each has to define.
 */
import { db } from '#lib/server/db/index.ts';
import { desc, eq } from 'drizzle-orm';
import { cheat_sheets, project_stories } from '#lib/server/db/schema.ts';
import type { VersionBinding } from '#lib/server/ai-chat/entity-versions.ts';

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
export interface TextRow {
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
	/**
	 * Something beside the text was done to it: a post that was published, or
	 * given a summary or a cover. Undoing the add that made the row would delete
	 * that with it, so it is refused then. Absent for a kind with nothing of the
	 * sort, and only `read` answers it.
	 */
	workedOn?: boolean;
}

/**
 * What a create decides, for the kinds an agent may start.
 *
 * One value, which names the row. A first text may come with the call, and
 * `insert` never sees it: it is recorded as a version afterwards, so it is read
 * before it counts like every other (`text-create-capabilities.ts`).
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

	/**
	 * What the row holds, column by column, for an undo of `setText`. Only for a
	 * kind whose text is assembled from several: a line like "Result:" in the
	 * middle of one section starts another when the text is taken apart again.
	 */
	parts?: {
		read(id: number, profileId: number): Promise<TextParts | null>;
		write(id: number, profileId: number, parts: TextParts): Promise<void>;
	};
}

export type TextParts = Record<string, string | null>;

/**
 * A kind that carries a create, which is what TEXT_CREATE_KIND_NAMES lists.
 *
 * The whole of the binding between the policy and the implementation: TEXT_KINDS
 * is typed to hold one of these at every name the policy lists, so adding a name
 * there without writing its create is a type error rather than a tool that
 * throws on its first call.
 */
export type CreatableKindDef = TextKindDef & { create: TextCreateDef };

/**
 * Where a newly created row goes in the applicant's own ordering: last.
 *
 * The two profile-owned creatable kinds are hand-orderable lists, and both API
 * routes that create one compute this the same way. Reproducing it slightly
 * differently here is how an agent's cheat sheet would land somewhere the
 * applicant's own button never puts one. A letter is created with no `sort`,
 * which is its place in date order, so letters never reach this.
 */
export async function nextSort(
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
