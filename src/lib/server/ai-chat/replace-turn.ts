/**
 * Sending a changed message again, on the followup route of every text: the turn
 * it replaces goes first, with everything after it, and comes back when the new
 * one fails.
 */
import { error } from '@sveltejs/kit';
import { TEXT_KINDS, type TextKind } from '#lib/server/texts/profile-texts.ts';
import { sameText } from '#lib/utils/same-text.ts';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	KeptVersionError,
	putVersionsBack,
	syncLiveText,
	type TrimmedTrail,
	trimVersionsFrom
} from './entity-versions';

/** Which text it is about. */
export interface TextOf {
	kind: TextKind;
	id: number;
	profileId: number;
}

/** What the new turn has to know of the text the removed one left on the row. */
export interface TextLeft {
	/** An AI wrote it, so it is not to be kept as the applicant's own. */
	leftByAi?: boolean;
	/**
	 * The text from before the removed turn, which the message is about. Not when
	 * the applicant wrote the text on the row: the turn goes on from theirs.
	 */
	before?: string | null;
}

/** What `writeInPlaceOf` needs to put a removed turn back, or the text it left. */
export interface ReplacedTurn extends TextLeft {
	trail: TrimmedTrail;
	/** The removed version whose text the row holds, when no other version has that text. */
	held: Record<string, unknown> | null;
}

const contentOf = (version: Record<string, unknown>) => (version.content as string | null) ?? '';

/** `trimVersionsFrom`, answering 409 with the reason when it takes too much along. */
export async function removeReplacedTurn(
	{ kind, id, profileId }: TextOf,
	{ replaceVersionId, lastShownId }: { replaceVersionId: number; lastShownId?: number }
) {
	const { versions, read } = TEXT_KINDS[kind];
	const text = (await read(id, profileId))?.committed;
	let trimmed;
	try {
		trimmed = await trimVersionsFrom(versions, id, replaceVersionId, lastShownId);
	} catch (cause) {
		if (cause instanceof KeptVersionError) error(409, cause.message);
		throw cause;
	}

	const { trail } = trimmed;
	const holds = (version: Record<string, unknown>) => sameText(contentOf(version), text);
	// The first of two with one text wrote it. One that waits was never the text.
	const same = text?.trim() && !trail.kept.some(holds) ? trail.removed.filter(holds) : [];
	const held = same.find((version) => !version.waiting) ?? same[0] ?? null;
	const leftByAi = held !== null && held.source !== 'manual_edit';
	const before = trail.kept.findLast((version) => contentOf(version).trim());
	const replaced: ReplacedTurn = {
		trail,
		held,
		leftByAi,
		before: leftByAi && before ? contentOf(before) : null
	};
	return { ...trimmed, replaced };
}

/**
 * Write the turn that comes in place of what `removeReplacedTurn` took. The model
 * has to read the thread without the old turn, so that goes before the call, and a
 * call that fails puts it back. `replaced` is null for a message that replaces
 * nothing, which has nothing to put back.
 */
export async function writeInPlaceOf<T extends { success: boolean }>(
	text: TextOf,
	replaced: ReplacedTurn | null,
	setAiChat: (aiChatId: number | null) => Promise<unknown>,
	write: () => Promise<T>
): Promise<T> {
	if (!replaced) return await write();
	const { versions } = TEXT_KINDS[text.kind];
	let written = false;
	try {
		// The applicant's own goes back first, or the turn keeps a copy without its marks.
		if (!replaced.leftByAi) await keepTextInUse(text, replaced);
		const result = await write();
		written = result.success;
		return result;
	} finally {
		try {
			if (written) await keepTextInUse(text, replaced);
			else await setAiChat(await putVersionsBack(versions, text.id, replaced.trail));
		} catch (cause) {
			// The caller hears how the turn went, which is the first of the two.
			console.error(
				`[texts] ${replaced.trail.removed.length} versions of ${text.kind} ${text.id} not ${written ? 'kept' : 'put back'}:`,
				cause instanceof Error ? cause.message.split('\n')[0] : String(cause)
			);
		}
	}
}

/**
 * A turn that did not change the text, such as one with only advice, leaves a removed
 * version's text in use. That is a version again then, with its own author and in its
 * own place, but without the message and the reply that went: without one the timeline
 * cannot show the text in use, and the next save overwrites it or takes it for the
 * applicant's own. The text itself is left alone here, since a post can be public; one
 * with marks has already followed the versions that are left.
 */
async function keepTextInUse({ kind, id, profileId }: TextOf, { held }: ReplacedTurn) {
	if (!held) return;
	const { versions, read } = TEXT_KINDS[kind];
	const text = (await read(id, profileId))?.committed;
	if (!sameText(text, contentOf(held))) return;
	const trail: { content: string | null }[] = await db
		.select({ content: versions.table.content })
		.from(versions.table)
		.where(eq(versions.fk, id));
	if (trail.some((version) => sameText(version.content, text))) return;
	await db
		.insert(versions.table)
		.values({ ...held, ai_chat: null, ai_feedback: null, user_request: null });
	await syncLiveText(versions, id);
}
