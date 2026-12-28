/**
 * Sending a changed message again, on the followup route of every text: the turn
 * it replaces goes first, with everything after it, and comes back when the new
 * one fails.
 */
import { error } from '@sveltejs/kit';
import { TEXT_KINDS, type TextKind, type TextParts } from '#lib/server/texts/profile-texts.ts';
import {
	ensureBaselineVersion,
	KeptVersionError,
	putVersionsBack,
	type TrimmedTrail,
	trimVersionsFrom
} from './entity-versions';

/** Which text it is about. */
export interface TextOf {
	kind: TextKind;
	id: number;
	profileId: number;
}

/** What `writeInPlaceOf` needs to put a removed turn back, or to keep its draft. */
export interface ReplacedTurn {
	trail: TrimmedTrail;
	/** The text on the row is a removed draft (`trimVersionsFrom`). */
	leftByAi: boolean;
	/** The text in use went along, and the newest version left took its place. */
	rewound: { from: string; parts: TextParts | null; to: string } | null;
}

/** `trimVersionsFrom`, answering 409 with the reason when it takes too much along. */
export async function removeReplacedTurn(
	{ kind, id, profileId }: TextOf,
	{ replaceVersionId, lastShownId }: { replaceVersionId: number; lastShownId?: number }
) {
	const { versions, read, parts, setText } = TEXT_KINDS[kind];
	const row = await read(id, profileId);
	const partsWere = (await parts?.read(id, profileId)) ?? null;
	let trimmed;
	try {
		trimmed = await trimVersionsFrom(versions, id, replaceVersionId, lastShownId);
	} catch (cause) {
		if (cause instanceof KeptVersionError) error(409, cause.message);
		throw cause;
	}

	const { trail, leftByAi, remainingContent } = trimmed;
	const text = row?.committed;
	const holds = (version: Record<string, unknown>) => version.content === text;
	let rewound: ReplacedTurn['rewound'] = null;
	// As when the version is deleted on the page. A text with marks has followed them.
	if (
		text &&
		!row.marks &&
		remainingContent !== null &&
		trail.removed.some(holds) &&
		!trail.kept.some(holds)
	) {
		await setText(id, profileId, remainingContent);
		rewound = { from: text, parts: partsWere, to: remainingContent };
	}
	const replaced: ReplacedTurn = { trail, leftByAi, rewound };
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
	let written = false;
	try {
		const result = await write();
		written = result.success;
		return result;
	} finally {
		try {
			if (written) await keepRemovedDraft(text, replaced);
			else await putBack(text, replaced, setAiChat);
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
 * A turn that wrote no text, only advice, leaves the removed draft on the row. It is
 * a version again then, and the AI's: without one the timeline cannot show it, and
 * the next save takes it for the applicant's own.
 */
async function keepRemovedDraft({ kind, id, profileId }: TextOf, { leftByAi }: ReplacedTurn) {
	if (!leftByAi) return;
	const { versions, read } = TEXT_KINDS[kind];
	const row = await read(id, profileId);
	await ensureBaselineVersion(versions, id, row?.committed ?? null, 'ai_generation');
}

async function putBack(
	{ kind, id, profileId }: TextOf,
	{ trail, rewound }: ReplacedTurn,
	setAiChat: (aiChatId: number | null) => Promise<unknown>
) {
	const { versions, read, parts, setText } = TEXT_KINDS[kind];
	await setAiChat(await putVersionsBack(versions, id, trail));
	// Not over what the applicant saved in the meantime.
	if (!rewound || (await read(id, profileId))?.committed !== rewound.to) return;
	if (parts && rewound.parts) await parts.write(id, profileId, rewound.parts);
	else await setText(id, profileId, rewound.from);
}
