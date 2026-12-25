/**
 * The order of the entries in a section.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, sql } from 'drizzle-orm';
import { touchProfile } from '../touch-profile';
import type { ProfileResource, ProfileResourceName } from '../resources';
import { type ProfileActor, type WriteAck, resourceFor } from './types';
import { ownedRows, readOwnedRows } from './rows';
import { logChange } from './change-log';

/**
 * Where a new row's `sort` goes.
 *
 * `unsorted` is not "no opinion" — it is the opinion that this list is ordered
 * by date until someone drags something, and a create must not be the thing
 * that flips it to manual.
 */
export async function nextSort(
	resource: ProfileResource,
	actor: ProfileActor,
	parentId?: number
): Promise<number | null> {
	if (resource.newRowPlacement === 'unsorted') return null;

	// Within the group for a parent-owned row, not across the profile: skills are
	// ordered inside their category, and appending against a profile-wide maximum
	// would put every new skill after every skill in every other group.
	const scope =
		resource.owner.via === 'parent' && parentId !== undefined
			? eq(resource.owner.column, parentId)
			: ownedRows(resource, actor);

	const [last] = await db
		.select({ max: sql<number | null>`max(${resource.table.sort})` })
		.from(resource.table)
		.where(scope);

	return (last?.max ?? -1) + 1;
}

/**
 * Put the section's rows in the given order.
 *
 * Ids the actor doesn't own are not an error and not a write — the update is
 * scoped to their profile, so a foreign id simply matches nothing. That was the
 * behaviour of all five reorder implementations this replaces and it is the
 * right one: a stale tab posting an order containing a since-deleted row should
 * reorder what remains, not fail.
 */
export async function reorderRows(
	name: ProfileResourceName,
	actor: ProfileActor,
	order: number[]
): Promise<WriteAck> {
	const resource = resourceFor(name);

	// Read before writing, and only when someone is going to read the history:
	// the order a reorder replaces exists nowhere else, and an undo of one is
	// nothing but that list. The ids are the caller's, so the previous order is
	// the same set as the section reads them today.
	const previous = actor.source ? await currentOrder(name, actor, order) : [];

	await Promise.all(
		order.map((id, index) =>
			db
				.update(resource.table)
				.set({ sort: index, date_updated: new Date() })
				.where(and(eq(resource.table.id, id), ownedRows(resource, actor)))
		)
	);

	await touchProfile(actor.profileId);

	await logChange(
		actor,
		`reorder_${name}`,
		// No one row to name, so the section names itself. The undo ignores the
		// target and writes the list back.
		{ id: actor.profileId, label: resource.title },
		{ order },
		{ order: previous }
	);

	return { ok: true };
}

/** The section's rows, in the order it reads them, narrowed to the ones given. */
async function currentOrder(
	name: ProfileResourceName,
	actor: ProfileActor,
	only?: number[]
): Promise<number[]> {
	const wanted = only ? new Set(only) : null;
	const rows = await readOwnedRows(name, actor);
	return rows.map((row) => Number(row.id)).filter((id) => !wanted || wanted.has(id));
}

/** Drop the manual order, so the list falls back to whatever `orderBy` says next. */
export async function resetRowOrder(
	name: ProfileResourceName,
	actor: ProfileActor
): Promise<WriteAck> {
	const resource = resourceFor(name);

	const previous = actor.source ? await currentOrder(name, actor) : [];

	await db
		.update(resource.table)
		.set({ sort: null, date_updated: new Date() })
		.where(ownedRows(resource, actor));

	await touchProfile(actor.profileId);

	// Logged as a reorder, because that is what it is from the outside: the list
	// is in a different order afterwards, and putting it back is the same write.
	await logChange(
		actor,
		`reorder_${name}`,
		{ id: actor.profileId, label: resource.title },
		{ order: [] },
		{ order: previous }
	);

	return { ok: true };
}
