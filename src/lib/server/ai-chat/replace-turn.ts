/**
 * Sending a changed message again, on the followup route of every text: the turn
 * it replaces goes first, with everything after it, and comes back when the new
 * one fails.
 */
import { error } from '@sveltejs/kit';
import {
	KeptVersionError,
	putVersionsBack,
	type TrimmedTrail,
	trimVersionsFrom,
	type VersionBinding
} from './entity-versions';

/** `trimVersionsFrom`, answering 409 with the reason when it takes too much along. */
export async function removeReplacedTurn(
	vt: VersionBinding,
	entityId: number,
	{ replaceVersionId, lastShownId }: { replaceVersionId: number; lastShownId?: number }
) {
	try {
		return await trimVersionsFrom(vt, entityId, replaceVersionId, lastShownId);
	} catch (cause) {
		if (cause instanceof KeptVersionError) error(409, cause.message);
		throw cause;
	}
}

/**
 * Write the turn that comes in place of what `removeReplacedTurn` took. The model
 * has to read the thread without the old turn, so that goes before the call, and a
 * call that fails puts it back. `replaced` is null for a message that replaces
 * nothing, which has nothing to put back.
 */
export async function writeInPlaceOf<T extends { success: boolean }>(
	vt: VersionBinding,
	entityId: number,
	replaced: TrimmedTrail | null,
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
		if (!written) {
			try {
				await setAiChat(await putVersionsBack(vt, entityId, replaced));
			} catch (cause) {
				// The caller hears why the turn failed, which is the first of the two.
				console.error(
					`[texts] ${replaced.removed.length} versions of ${vt.fkName} ${entityId} not put back:`,
					cause instanceof Error ? cause.message.split('\n')[0] : String(cause)
				);
			}
		}
	}
}
