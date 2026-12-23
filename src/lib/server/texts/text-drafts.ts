/**
 * The unsaved edit of a text, kept on the server as it is typed.
 *
 * Saving a version stays the applicant's own act. This is what is on the screen
 * before that: written every moment or so, given back when the page is opened
 * again, here or in another browser, and deleted once it is saved as a version
 * or discarded. See `text_drafts` in the schema.
 *
 * Every write names the revision it is based on. Two windows on one text would
 * otherwise overwrite each other without either showing it: the older one's
 * next keystroke would put its whole text back.
 *
 * Nothing here checks whose text it is. The callers do (`ownedText`).
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { text_drafts } from '#lib/server/db/schema.ts';
import type { DraftText, StoredDraft } from '#lib/texts/draft-types.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type { TextKind } from './profile-texts';

const OWNER = {
	letter: 'letter_id',
	question: 'question_id',
	story: 'story_id',
	cheat_sheet: 'cheat_sheet_id',
	post: 'post_id'
} as const satisfies Record<TextKind, keyof typeof text_drafts.$inferSelect>;

const RETURNED = {
	content: text_drafts.content,
	baseVersionId: text_drafts.base_version_id,
	revision: text_drafts.revision
};

/** The draft of one text, or null when nothing on it is unsaved. */
export async function readDraft(kind: TextKind, textId: number): Promise<StoredDraft | null> {
	const [draft] = await db
		.select(RETURNED)
		.from(text_drafts)
		.where(eq(text_drafts[OWNER[kind]], textId));
	return draft ?? null;
}

/**
 * What became of a write. `ok: false` means the draft is not the one the caller
 * last saw, and `draft` is what is there now: null when it was saved as a
 * version or discarded in the meantime.
 */
export type DraftWrite = { ok: boolean; draft: StoredDraft | null };

/** Store what is typed. `revision` is the draft it replaces, null for the first write. */
export async function writeDraft(
	kind: TextKind,
	textId: number,
	{ content, baseVersionId }: DraftText,
	revision: string | null
): Promise<DraftWrite> {
	const owner = text_drafts[OWNER[kind]];
	const [written] =
		revision === null
			? await db
					.insert(text_drafts)
					.values({ [OWNER[kind]]: textId, content, base_version_id: baseVersionId })
					.onConflictDoNothing({ target: owner })
					.returning(RETURNED)
			: await db
					.update(text_drafts)
					.set({
						content,
						base_version_id: baseVersionId,
						revision: crypto.randomUUID(),
						date_updated: new Date()
					})
					.where(and(eq(owner, textId), eq(text_drafts.revision, revision)))
					.returning(RETURNED);
	if (written) return { ok: true, draft: written };

	// The same words are no conflict: a write whose answer got lost is sent again
	// with the revision from before it.
	const current = await readDraft(kind, textId);
	const same = current?.content === content && current.baseVersionId === baseVersionId;
	return { ok: same, draft: current };
}

/** Discard the draft the caller last saw. One already gone is fine. */
export async function discardDraft(
	kind: TextKind,
	textId: number,
	revision: string
): Promise<DraftWrite> {
	await db
		.delete(text_drafts)
		.where(and(eq(text_drafts[OWNER[kind]], textId), eq(text_drafts.revision, revision)));
	const left = await readDraft(kind, textId);
	return { ok: left === null, draft: left };
}

/**
 * The text was saved as a version: drop the draft that says the same. One that
 * says something else is another window's, and stays.
 */
export async function clearSavedDraft(
	kind: TextKind,
	textId: number,
	saved: string | null
): Promise<void> {
	const draft = await readDraft(kind, textId);
	if (draft && sameText(draft.content, saved)) await discardDraft(kind, textId, draft.revision);
}
