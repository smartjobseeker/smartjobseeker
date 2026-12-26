/**
 * What a letter's or an answer's versions are marked as, and which one is the text.
 *
 * Every version starts as a draft. The applicant marks one final when they are
 * satisfied with it, and a version that went out keeps the day it did. The text
 * itself, what gets copied and what the assistant works from, follows the marks:
 * the final version, else the last one sent, else the newest. So a text always
 * says something once it has a version, and taking a mark away never empties it.
 *
 * What the applicant types is the text, also after a final version: writing on says
 * it was not the last word, so the mark goes and the text is a draft again. `was_final`
 * remembers which version had it, for the page to say so and for a delete of what came
 * after to give it back (`reopenFinal`, `restoreFinal` in entity-versions.ts). Once a
 * version was sent none of this happens: what the employer has stays the text until
 * they mark another one final.
 *
 * A version an AI wrote, the app's own or a connected one, waits instead when the text
 * said something already: it is not the text until the applicant uses it, and a final
 * version stays final until then. A mark they set on it counts as that, for as
 * long as it is there. An empty text takes a first draft at once, and that draft
 * stays `undecided` until they use, mark or replace it, so nothing records it as
 * sent on a connected app's word (`version-marks.ts`).
 *
 * The app's own AI goes on from what it wrote last, also while that waits: "make it
 * shorter", then "and more direct". `workingVersion` is that one.
 *
 * Stories, cheat sheets and posts have no marks. They are never finished, and
 * the version in use is what a page shows, so there one is put in use instead.
 * That goes for a letter of type `cheat_sheet` too.
 */

/** A mark as the timeline sets it. */
export const VERSION_MARKS = ['final', 'draft', 'sent', 'unsent', 'accepted'] as const;
export type VersionMark = (typeof VERSION_MARKS)[number];

export type TextStatus = 'empty' | 'draft' | 'final' | 'sent';

export interface MarkedVersion {
	id: number;
	final?: boolean | null;
	/** YYYY-MM-DD */
	sent_on?: string | null;
	/** Not optional: a query that leaves it out would show an unread version as the text. */
	waiting: boolean | null | undefined;
	/** An AI wrote it, and the applicant neither used it nor chose another over it. */
	undecided?: boolean | null;
}

/** With what `workingVersion` asks besides. */
export interface TrailVersion extends MarkedVersion {
	source: string;
	undecided: boolean | null | undefined;
}

/** What a connected app's versions are recorded as (`VersionSource`). */
export const APP_SOURCE = 'agent_revision';

/** Whether a letter of this type has marks. Every answer does. */
export const letterHasMarks = (letterType: string): boolean => letterType !== 'cheat_sheet';

/** Whether a version is still an AI's suggestion, which is never the text. */
export const isUnread = (v: MarkedVersion): boolean => !!v.waiting && !v.final && !v.sent_on;

const newestOf = <T extends MarkedVersion>(versions: readonly T[]): T | null =>
	versions.reduce<T | null>((best, v) => (!best || v.id > best.id ? v : best), null);

/** The newest that is not waiting, which is the text while nothing is marked. */
const newestVersion = <T extends MarkedVersion>(versions: readonly T[]): T | null =>
	newestOf(versions.filter((v) => !isUnread(v)));

/**
 * The version a change or a review here is of: the newest, passing over what a
 * connected app suggested and what the applicant chose another version over.
 * `canBeRevised` (entity-versions.ts) asks the same in SQL.
 */
export const workingVersion = <T extends TrailVersion>(versions: readonly T[]): T | null =>
	newestOf(versions.filter((v) => !isUnread(v) || (v.undecided && v.source !== APP_SOURCE)));

/**
 * The version that is the text. `versions` holds only those with a text of their
 * own, in any order. `syncLiveText` (entity-versions.ts) asks the same in SQL.
 */
export function liveVersion<T extends MarkedVersion>(versions: readonly T[]): T | null {
	const lastSent = versions.reduce(
		(day, v) => (v.sent_on && v.sent_on > day ? v.sent_on : day),
		''
	);
	return (
		versions.find((v) => v.final) ??
		(lastSent ? newestOf(versions.filter((v) => v.sent_on === lastSent)) : newestVersion(versions))
	);
}

/** Whether a version went out, after which only a mark set by hand changes the text. */
export const wentOut = (versions: readonly MarkedVersion[]): boolean =>
	versions.some((v) => !!v.sent_on);

/**
 * The versions the applicant can still say yes to. One older than the text was
 * passed over, and so was one that was there when they marked another final. Once a
 * version was sent it takes a new "final" to change what the text says.
 */
export function waitingVersions<T extends MarkedVersion>(versions: readonly T[]): T[] {
	if (wentOut(versions)) return [];
	const live = liveVersion(versions);
	return versions.filter(
		(v) => isUnread(v) && (!live || (v.id > live.id && (!live.final || !!v.undecided)))
	);
}

/** The timeline's entries that hold a text, as `liveVersion` and `textStatus` take them. */
export function markedEntries(
	entries: readonly {
		versionId: number;
		type: string;
		content?: string | null;
		final?: boolean;
		sentOn?: string | null;
		waiting?: boolean;
		undecided?: boolean;
	}[]
): TrailVersion[] {
	return entries
		.filter((e) => e.content?.trim())
		.map((e) => ({
			id: e.versionId,
			source: e.type,
			final: e.final,
			sent_on: e.sentOn,
			waiting: e.waiting,
			undecided: e.undecided
		}));
}

/** Where a text stands, for the lists. `text` is what the row holds. */
export function textStatus(
	text: string | null | undefined,
	versions: readonly MarkedVersion[]
): TextStatus {
	if (!text?.trim()) return 'empty';
	const live = liveVersion(versions);
	if (live?.sent_on) return 'sent';
	return live?.final ? 'final' : 'draft';
}
