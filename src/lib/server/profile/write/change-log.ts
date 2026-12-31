/**
 * Records a write for Recent Changes.
 */
import { changeIsLive } from '#lib/server/legal/notices.ts';
import { recordChangeQuietly } from '../change-log';
import type { ProfileActor } from './types';

/**
 * What a person's changes were not recorded for before the fields had a history.
 * They wait for the message that says so (`legal/notices.ts`), as Basic Info and
 * the translations do. The other sections were on Recent Changes already.
 */
const NEW_WITH_FIELD_HISTORY = /^[a-z]+_(skill|skill_category)$/;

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
	target: { id: number; label: string },
	fields: Record<string, unknown>,
	previous: Record<string, unknown>
): Promise<void> {
	if (!actor.source) return;
	if (
		actor.source === 'ui' &&
		NEW_WITH_FIELD_HISTORY.test(action) &&
		!(await changeIsLive('field-history'))
	) {
		return;
	}
	await recordChangeQuietly({
		profileId: actor.profileId,
		source: actor.source,
		action,
		target,
		fields,
		previous
	});
}
