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
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
	application_letters,
	application_questions,
	cheat_sheets,
	posts,
	project_stories
} from '#lib/server/db/schema.ts';
import {
	buildConversation,
	summarizeMarks,
	summarizeVersions,
	type VersionSource,
	type VersionTrailSummary
} from '#lib/server/ai-chat/entity-versions.ts';
import { type TextStatus, textStatus } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';
import { PLACEHOLDER_TITLES } from './unnamed';
import {
	type TextKind,
	type TextKindDef,
	type TextParts,
	type CreatableTextKind,
	type CreatableKindDef,
	TITLE_MAX,
	type TextRow,
	TEXT_KIND_NAMES,
	TEXT_READ_CHARS
} from './profile-texts/types';
import { letterKind } from './profile-texts/letters';
import { questionKind } from './profile-texts/questions';
import { storyKind } from './profile-texts/stories';
import { cheatSheetKind } from './profile-texts/cheat-sheets';
import { postKind } from './profile-texts/posts';

export {
	TEXT_READ_CHARS,
	TITLE_MAX,
	QUESTION_MAX,
	TEXT_KIND_NAMES,
	type TextKind,
	TEXT_CREATE_KIND_NAMES,
	type CreatableTextKind,
	isTextKind,
	type TextCreateDef,
	type TextSubject,
	type TextCreateAbout,
	type TextKindDef,
	shorten
} from './profile-texts/types';

export const TEXT_PAGE_DEFAULT = 20;
export const TEXT_PAGE_MAX = 50;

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

/** The before-image's part for `restoreText`: nothing for a kind with one column. */
export async function textPartsImage(
	def: TextKindDef,
	id: number,
	profileId: number
): Promise<{ text_parts?: TextParts }> {
	const parts = await def.parts?.read(id, profileId);
	return parts ? { text_parts: parts } : {};
}

/** Undo a `setText`: the columns as they were, or the text where none were recorded. */
export async function restoreText(
	def: TextKindDef,
	id: number,
	profileId: number,
	previous: Record<string, unknown>,
	text: string | null
): Promise<void> {
	const parts = previous.text_parts;
	if (def.parts && parts && typeof parts === 'object') {
		await def.parts.write(id, profileId, parts as TextParts);
	} else await def.setText(id, profileId, text);
}
