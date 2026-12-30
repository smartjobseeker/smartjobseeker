/**
 * Records a write for Recent Changes.
 */
import { recordChangeQuietly } from '../change-log';
import type { ProfileActor } from './types';

/**
 * Write one line of history, if this actor is one whose changes are history.
 *
 * Called after the write, never before, and never in a way that can fail it:
 * the change has happened by the time this runs, so a logging error is reported
 * to the server and swallowed here. See `change-log.ts`.
 *
 * `action` is a capability name: an edit through this layer and an edit through
 * a proposal are the same write and undo identically, and a delete here is the
 * same `delete_<section>` an approved request applies (`delete-capabilities.ts`).
 */
export async function logChange(
	actor: ProfileActor,
	action: string,
	target: { id: number; label: string; saved?: boolean },
	fields: Record<string, unknown>,
	previous: Record<string, unknown>
): Promise<void> {
	if (!actor.source) return;
	await recordChangeQuietly({
		profileId: actor.profileId,
		source: actor.source,
		action,
		target,
		fields,
		previous
	});
}
