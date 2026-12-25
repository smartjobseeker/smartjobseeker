/**
 * Finds rows through their owner, so nobody reaches another profile's.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, getTableColumns, inArray, sql, type SQL } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import type { ProfileResource, ProfileResourceName, SectionRow } from '../resources';
import { type ProfileActor, resourceFor, type WriteResult, refuse, capitalize } from './types';

/* ------------------------------------------------------------------ *
 * Ownership
 *
 * Most sections carry `profile_id`; the rest reach it through a parent row, and
 * one — a project technology — through two. Everything below asks the
 * declaration which it is holding rather than reading a column that most tables
 * happen to have. See `ResourceOwner`.
 *
 * `ownedRows` used to refuse a chain outright, on the grounds that scoping a
 * write through two joins is a different query than the one written there. That
 * was the mistaken half: it is the same query nested once more, and recursing
 * came to fewer lines than the refusal was. What survives of the caution is
 * `MAX_OWNER_DEPTH`, which turns a declaration pointing a section at itself into
 * a loud failure rather than a hang at the bottom of every read.
 * ------------------------------------------------------------------ */

/**
 * How far a row may be from its profile.
 *
 * Three is what the declaration uses — a project technology sits under a
 * project, under a role, under the profile — and the bound is for the case the
 * declaration does not have: a cycle.
 */
const MAX_OWNER_DEPTH = 4;

/** Rows of this section the actor owns, as a condition usable in any statement. */
export function ownedRows(resource: ProfileResource, actor: ProfileActor, depth = 0): SQL {
	const { owner } = resource;
	if (owner.via === 'profile') return eq(owner.column, actor.profileId);

	if (depth >= MAX_OWNER_DEPTH) {
		throw new Error(`Ownership chain deeper than ${MAX_OWNER_DEPTH} at ${owner.parent}`);
	}

	// A subquery rather than a join, so this composes into an UPDATE or a DELETE
	// the same way it composes into a SELECT — and so a chain is one more of the
	// same rather than a second shape.
	const parent = resourceFor(owner.parent);
	return inArray(
		owner.column,
		db
			.select({ id: parent.table.id })
			.from(parent.table)
			.where(ownedRows(parent, actor, depth + 1))
	);
}

/**
 * The profile a row belongs to, and — for a parent-owned row — what its parent
 * is called.
 *
 * The label comes back with the profile id because finding one costs the same
 * read as the other, and every caller that has just checked ownership is about
 * to want the parent's name: it is the value the row shows for its declared
 * `nameField`.
 */
async function ownerOf(
	resource: ProfileResource,
	row: Record<string, unknown>
): Promise<{ profileId: number | null; parentLabel?: string }> {
	const { owner } = resource;
	if (owner.via === 'profile') {
		const value = row.profile_id;
		return { profileId: value === null || value === undefined ? null : Number(value) };
	}

	const parentId = row[owner.key];
	if (parentId === null || parentId === undefined) return { profileId: null };

	const parent = resourceFor(owner.parent);
	const [parentRow] = await db
		.select()
		.from(parent.table)
		.where(eq(parent.table.id, Number(parentId)))
		.limit(1);
	if (!parentRow) return { profileId: null };

	// Labelled from the enriched row, not the raw one. A parent that is itself
	// parent-owned names ITS parent in its label — a project reads "the migration
	// — Backend Developer at Initech" — and that name is a joined column rather
	// than one this bare select returned. Labelling the raw row would produce
	// "the migration" here and the long form in `readOwnedRows`, so a name
	// resolved against one would not match a row read through the other.
	const found = await ownerOf(parent, parentRow as Record<string, unknown>);
	return {
		profileId: found.profileId,
		parentLabel: parent.rowLabel(
			withParentName(parent, parentRow as Record<string, unknown>, found.parentLabel)
		)
	};
}

/**
 * A row as callers read it: its own columns, plus the parent's name under the
 * field the section declared for it.
 *
 * This is what makes a parent-owned section look like every other one to
 * everything downstream. The assistant's current values, the MCP read tool and
 * a proposal card all read a row by field name, and none of them should have to
 * know that one section's `category` is a join away.
 */
export function withParentName(
	resource: ProfileResource,
	row: Record<string, unknown>,
	parentLabel?: string
): SectionRow {
	if (resource.owner.via !== 'parent') return row as unknown as SectionRow;
	return { ...row, [resource.owner.nameField]: parentLabel ?? null } as unknown as SectionRow;
}

/**
 * Resolve a signed-in user's actor for a row they claim to own.
 *
 * The REST endpoints authenticate a *user*, but everything below authorizes a
 * *profile*, and a user may own several. Rather than teach the write layer a
 * second ownership vocabulary, this translates once: find the row, follow it to
 * its profile, and hand back an actor only if that profile is the user's.
 *
 * The write call that follows re-checks ownership against the row it reads for
 * itself. That is not redundant — it is the same rule applied to a fresh read,
 * so a caller holding a stale id cannot smuggle one past the gate.
 */
export async function actorForRow(
	name: ProfileResourceName,
	id: number,
	userId: string
): Promise<ProfileActor | null> {
	const resource = resourceFor(name);

	const [row] = await db.select().from(resource.table).where(eq(resource.table.id, id)).limit(1);
	if (!row) return null;

	const { profileId } = await ownerOf(resource, row as Record<string, unknown>);
	if (profileId === null) return null;

	const owner = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, profileId), eq(profiles.user_id, userId)),
		columns: { id: true }
	});
	if (!owner) return null;

	return { profileId };
}

/**
 * The actor's row, or null.
 *
 * The read half of `findOwnedRow`, for callers that want a row rather than a
 * write — a capability resolving the page's target, and anything rendering what
 * it is about to change. Collapses "missing" and "not yours" into one answer
 * because a reader has nothing to do with the difference.
 */
export async function readOwnedRow(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number
): Promise<SectionRow | null> {
	const found = await findOwnedRow(resourceFor(name), actor, id);
	return found.ok ? found.row : null;
}

/**
 * Every row of a section this actor owns, in the section's declared order.
 *
 * The read behind a list page, and behind a capability offering the assistant a
 * choice of rows. Scoped to the actor in the query rather than filtered after,
 * so a row that is not theirs is never in memory to be leaked by a later bug.
 */
export async function readOwnedRows(
	name: ProfileResourceName,
	actor: ProfileActor
): Promise<SectionRow[]> {
	const resource = resourceFor(name);

	if (resource.owner.via === 'profile') {
		const rows = await db
			.select()
			.from(resource.table)
			.where(eq(resource.owner.column, actor.profileId))
			.orderBy(...resource.orderBy);

		return rows as unknown as SectionRow[];
	}

	// Joined rather than scoped by subquery, because this read wants two things
	// the subquery cannot give it: the parent's name on every row, and an order
	// that starts with the parent's — a skills list reads by group first, and a
	// group is a column on the other table.
	const parent = resourceFor(resource.owner.parent);
	const rows = await db
		.select({
			row: getTableColumns(resource.table),
			parent: getTableColumns(parent.table)
		})
		.from(resource.table)
		.innerJoin(parent.table, eq(resource.owner.column, parent.table.id))
		.where(ownedRows(resource, actor))
		.orderBy(...resource.orderBy);

	// The join reaches the parent and stops there, which is one row short when
	// the parent is itself parent-owned: a project's own label names the role it
	// is under, and that name is not a column this select returned. So for the
	// one chained section, the labels come from reading the parent as a section —
	// the same call `findParentNamed` matches against, which is what keeps a name
	// the model is shown identical to a name it can resolve.
	const labels =
		parent.owner.via === 'parent'
			? new Map(
					(await readOwnedRows(resource.owner.parent, actor)).map((row) => [
						Number(row.id),
						parent.rowLabel(row)
					])
				)
			: null;

	return rows.map(({ row, parent: parentRow }) => {
		const parentId = Number((parentRow as Record<string, unknown>).id);
		return withParentName(
			resource,
			row as Record<string, unknown>,
			labels?.get(parentId) ?? parent.rowLabel(parentRow as unknown as SectionRow)
		);
	});
}

/**
 * How many rows of a section the actor has.
 *
 * A count rather than a read, because the one caller that wants this — the
 * manifest the assistant gets on every turn — wants only the difference between
 * "none yet" and "some", and a skills section is a hundred rows to fetch for a
 * number.
 */
export async function countOwnedRows(
	name: ProfileResourceName,
	actor: ProfileActor
): Promise<number> {
	const resource = resourceFor(name);

	const [row] = await db
		.select({ rows: sql<number>`count(*)` })
		.from(resource.table)
		.where(ownedRows(resource, actor));

	return Number(row?.rows ?? 0);
}

/** Read a row and check it belongs to the actor, in that order so the two refusals stay distinct. */
export async function findOwnedRow(
	resource: ProfileResource,
	actor: ProfileActor,
	id: number
): Promise<WriteResult<{ row: SectionRow }>> {
	const [row] = await db.select().from(resource.table).where(eq(resource.table.id, id)).limit(1);

	if (!row) return refuse('not_found', `${capitalize(resource.label)} not found`);

	const owner = await ownerOf(resource, row as Record<string, unknown>);
	if (owner.profileId !== actor.profileId) {
		return refuse('unauthorized', 'Access denied');
	}

	return {
		ok: true,
		row: withParentName(resource, row as Record<string, unknown>, owner.parentLabel)
	};
}
