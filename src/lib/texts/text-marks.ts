/**
 * What a letter's or an answer's versions are marked as, and which one is the text.
 *
 * Every version starts as a draft. The applicant marks one final when they are
 * satisfied with it, and a version that went out keeps the day it did. The text
 * itself, what gets copied and what the assistant works from, follows the marks:
 * the final version, else the last one sent, else the newest. So a text always
 * says something once it has a version, and taking a mark away never empties it.
 *
 * A version a connected app wrote waits instead, when the text said something
 * already: nobody has read it yet, so it is not the text until the applicant uses
 * it. A mark they set on it counts as that, for as long as it is there.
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
}

/** Whether a letter of this type has marks. Every answer does. */
export const letterHasMarks = (letterType: string): boolean => letterType !== 'cheat_sheet';

/** Whether a version is still an app's suggestion, which is never the text. */
export const isUnread = (v: MarkedVersion): boolean => !!v.waiting && !v.final && !v.sent_on;

const newestOf = <T extends MarkedVersion>(versions: readonly T[]): T | null =>
	versions.reduce<T | null>((best, v) => (!best || v.id > best.id ? v : best), null);

/** The version a change starts from: the newest that is not waiting. */
export const newestVersion = <T extends MarkedVersion>(versions: readonly T[]): T | null =>
	newestOf(versions.filter((v) => !isUnread(v)));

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

/**
 * The versions the applicant can still say yes to. One older than the text was
 * passed over, and beside a final or a sent text it takes a new "final" to change
 * what the text says, as for any draft.
 */
export function waitingVersions<T extends MarkedVersion>(versions: readonly T[]): T[] {
	const live = liveVersion(versions);
	if (live?.final || live?.sent_on) return [];
	return versions.filter((v) => isUnread(v) && (!live || v.id > live.id));
}

/** The timeline's entries that hold a text, as `liveVersion` and `textStatus` take them. */
export function markedEntries(
	entries: readonly {
		versionId: number;
		content?: string | null;
		final?: boolean;
		sentOn?: string | null;
		waiting?: boolean;
	}[]
): MarkedVersion[] {
	return entries
		.filter((e) => e.content)
		.map((e) => ({ id: e.versionId, final: e.final, sent_on: e.sentOn, waiting: e.waiting }));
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
