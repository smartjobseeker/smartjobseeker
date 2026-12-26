/**
 * Sending a changed message again, on the followup route of every text: the turn
 * it replaces goes first, with everything after it.
 */
import { error } from '@sveltejs/kit';
import { KeptVersionError, trimVersionsFrom, type VersionBinding } from './entity-versions';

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
