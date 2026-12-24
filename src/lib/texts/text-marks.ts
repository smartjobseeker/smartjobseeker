/**
 * What a letter's or an answer's versions are marked as, and which one is the text.
 *
 * Every version starts as a draft. The applicant marks one final when they are
 * satisfied with it, and a version that went out keeps the day it did. The text
 * itself, what gets copied and what the assistant works from, follows the marks:
 * the final version, else the last one sent, else the newest. So a text always
 * says something once it has a version, and taking a mark away never empties it.
 *
 * Stories, cheat sheets and posts have no marks. They are never finished, and
 * the version in use is what a page shows, so there one is put in use instead.
 * That goes for a letter of type `cheat_sheet` too.
 */

/** A mark as the timeline sets it. */
export const VERSION_MARKS = ['final', 'draft', 'sent', 'unsent'] as const;
export type VersionMark = (typeof VERSION_MARKS)[number];

export type TextStatus = 'empty' | 'draft' | 'final' | 'sent';

export interface MarkedVersion {
	id: number;
	final?: boolean | null;
	/** YYYY-MM-DD */
	sent_on?: string | null;
}

/** Whether a letter of this type has marks. Every answer does. */
export const letterHasMarks = (letterType: string): boolean => letterType !== 'cheat_sheet';

/**
 * The version that is the text. `versions` holds only those with a text of their
 * own, in any order. `syncLiveText` (entity-versions.ts) asks the same in SQL.
 */
export function liveVersion<T extends MarkedVersion>(versions: readonly T[]): T | null {
	const newest = (list: readonly T[]) =>
		list.reduce<T | null>((best, v) => (!best || v.id > best.id ? v : best), null);
	const lastSent = versions.reduce(
		(day, v) => (v.sent_on && v.sent_on > day ? v.sent_on : day),
		''
	);
	return (
		versions.find((v) => v.final) ??
		(lastSent ? newest(versions.filter((v) => v.sent_on === lastSent)) : newest(versions))
	);
}

/** The timeline's entries that hold a text, as `liveVersion` and `textStatus` take them. */
export function markedEntries(
	entries: readonly {
		versionId: number;
		content?: string | null;
		final?: boolean;
		sentOn?: string | null;
	}[]
): MarkedVersion[] {
	return entries
		.filter((e) => e.content)
		.map((e) => ({ id: e.versionId, final: e.final, sent_on: e.sentOn }));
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
