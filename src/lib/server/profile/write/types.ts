/**
 * Who writes, and how a write answers.
 */
import type { EditSource } from '../change-log';
import { PROFILE_RESOURCES, type ProfileResource, type ProfileResourceName } from '../resources';

/**
 * Who is asking.
 *
 * A profile id, never a cookie and never a user id, because the two doors
 * disagree about what identifies a caller — the form actions resolve a
 * cookie-selected profile, the REST endpoints check `profiles.user_id` — and a
 * layer that accepted either would be authorizing by whichever one it was
 * handed. Each door converts to this first, and `actorForRow` is how the REST
 * side does it.
 */
export interface ProfileActor {
	profileId: number;
	isStaff?: boolean;
	/**
	 * Who is writing, for the change log — and whether to write one at all.
	 *
	 * Absent means "do not log", which is the capability path: `executeCapability`
	 * records a richer entry of its own, naming the capability and the proposal
	 * it came from, and a second row here would double every assistant edit in
	 * the history.
	 *
	 * Set to `'ui'` by the three doors a person comes through — the form-action
	 * factory, `requireRowActor`, and the section endpoint's profile check — so
	 * that a change made by hand and a change made by an agent land in the same
	 * feed. A fourth door has to opt in, which is the one part of this that is a
	 * convention rather than a guarantee.
	 */
	source?: EditSource;
}

/** Why a write was refused, for a caller to map onto its own error shape. */
export type WriteRefusal = 'not_found' | 'unauthorized' | 'invalid' | 'conflict';

export type WriteResult<T> =
	({ ok: true } & T) | { ok: false; reason: WriteRefusal; error: string };

/** A write whose only interesting outcome is that it happened. */
export type WriteAck = WriteResult<object>;

export function refuse(
	reason: WriteRefusal,
	error: string
): { ok: false; reason: WriteRefusal; error: string } {
	return { ok: false, reason, error };
}

export function resourceFor(name: ProfileResourceName): ProfileResource {
	return PROFILE_RESOURCES[name];
}

export function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Turn a column name into something worth showing a person: `author_position` → `Author position`. */
export function labelFor(field: string): string {
	return capitalize(field.replace(/_/g, ' '));
}
