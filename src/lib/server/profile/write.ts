/**
 * The one write path for a profile's sections, and the permission gate in front
 * of it.
 *
 * Three callers reach this: the form actions under `profile/(data)/*`, the REST
 * endpoints under `api/*` that the detail pages autosave through, and — from
 * Phase 1 — the assistant's capability registry, generated from the same
 * `PROFILE_RESOURCES` declaration rather than written beside it.
 *
 * They arrive with different shapes (FormData, a JSON patch, a model proposal)
 * and must land identical rows. Before this existed they did not: the form
 * actions wrote a `YYYY-MM-DD` string into the `date()` columns while the REST
 * layer wrapped the same value in `new Date()`, which the driver then
 * serialized in the server's local timezone — the stored day moved by one
 * either side of UTC depending on which door the edit came through. Nothing
 * errored. That is the failure mode a shared layer exists to remove, and the
 * reason this is worth doing before anything is generated on top of it.
 *
 * Modelled on `jobs/edit-job.ts`, which is the same idea for a job: both
 * writers meet in one function rather than one of them calling the other.
 * The difference is that jobs are bespoke enough to hand-write and profile
 * sections are not, so this is generic over a declaration.
 *
 * Nothing here knows about HTTP. Every operation returns a result its caller
 * maps onto its own vocabulary — `fail()` for a form, `error()` for a route, a
 * refusal card for a proposal — because those three disagree about what a
 * missing row should say and none of them should be teaching the others.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, getTableColumns, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { profiles } from '#lib/server/db/schema.ts';
import { coerceFields } from '#lib/server/utils/field-kinds.ts';
import { formatZodError } from '#lib/server/validation/api-schemas.ts';
import {
	isHiddenFromDocuments,
	namesDocumentTemplate,
	setProfileOnly
} from '#lib/profile-visibility.ts';
import { touchProfile } from './touch-profile';
import { refreshRequirementFitQuietly } from '#lib/server/jobs/requirement-fit.ts';
import { reapFileRefs } from '#lib/server/uploads/reap.ts';
import { recordChangeQuietly, type EditSource } from './change-log';
import {
	fieldKinds,
	isHideable,
	PROFILE_RESOURCES,
	type ProfileResource,
	type ProfileResourceName,
	type SectionRow
} from './resources';

/**
 * The sections a posting's formal requirements are held against
 * (profile/qualifications.ts). A write to one judges the profile's matches
 * again, in the background: the save does not wait for it, and the worker's
 * full run every few hours catches one that fails.
 */
const QUALIFICATION_SECTIONS: ReadonlySet<ProfileResourceName> = new Set([
	'education',
	'language',
	'certificate'
]);

function afterQualificationWrite(name: ProfileResourceName, profileId: number): void {
	if (!QUALIFICATION_SECTIONS.has(name)) return;
	void refreshRequirementFitQuietly({ profileId }, `a ${name} save`);
}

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
function ownedRows(resource: ProfileResource, actor: ProfileActor, depth = 0): SQL {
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
function withParentName(
	resource: ProfileResource,
	row: Record<string, unknown>,
	parentLabel?: string
): SectionRow {
	if (resource.owner.via !== 'parent') return row as unknown as SectionRow;
	return { ...row, [resource.owner.nameField]: parentLabel ?? null } as unknown as SectionRow;
}

/**
 * The parent row this name refers to, matched the way a person would mean it.
 *
 * Case- and space-insensitive against the parent's own `rowLabel`, scoped to
 * the actor, and it returns the parent's real label so a caller can report
 * which one it landed on. A miss is not an error here — the caller turns it
 * into a refusal that lists what does exist, which is the only refusal worth
 * reading.
 */
type ParentMatch =
	| { kind: 'found'; id: number; label: string }
	| { kind: 'none' }
	| { kind: 'ambiguous'; labels: string[]; identical: boolean };

/**
 * The separators a `rowLabel` builds a compound name out of.
 *
 * Matching a bare heading is allowed only up to one of these, so "Backend"
 * reaches "Backend (Python / Django)" and never "Backend Engineering". Keep in
 * step with the joins in `resources.ts` — `joined`'s two separators, and the
 * bracket a note or a version list opens with.
 */
const LABEL_JOINS = [' at ', ' — ', ' (', ' ['];

/** How well a label answers to a name, or null when it does not. */
function labelAnswersTo(label: string, wanted: string): 'exact' | 'expanded' | 'heading' | null {
	const held = label.trim().toLowerCase();
	if (held === wanted) return 'exact';

	// A label is cut to width for a card, so a long one carries an ellipsis and
	// the string it stands for is what you get by putting the omitted text back.
	// Told to copy "Backend (everything the fullstack-react version …)" exactly, a
	// model will sometimes write the note out in full instead — that names the
	// same row, and refusing it teaches nothing except that the ellipsis mattered.
	//
	// Split rather than `endsWith`, because the cut is not always at the end: a
	// group's note is truncated INSIDE the brackets, so the label still closes
	// with ")", and a skill's name is truncated before " — Category".
	const cut = held.indexOf('…');
	if (cut !== -1) {
		const head = held.slice(0, cut);
		const tail = held.slice(cut + 1);
		if (
			wanted.length >= head.length + tail.length &&
			wanted.startsWith(head) &&
			wanted.endsWith(tail)
		) {
			return 'expanded';
		}
	}

	// The heading alone. This is what `read_profile_section` hands back under the
	// parent's own name field, so it is what a caller reading the row rather than
	// the label will send.
	if (LABEL_JOINS.some((join) => held.startsWith(wanted + join))) return 'heading';

	return null;
}

/**
 * Which of these labels a caller meant, or why none of them can be said to be.
 *
 * Exported because there are two doors and they must not disagree. This one is
 * reached at write time, where the labels come from a fresh read; the chat's
 * `checkParent` is reached at validate time, where they come from the `current`
 * the model was shown. Both ask the same question, and while they answered it
 * separately the stricter of the two decided everything — so a name the write
 * layer would have resolved was refused a layer above it, and a fix that reached
 * only this function changed nothing anybody could observe.
 *
 * Pure and label-only, so it can be asked without a database.
 */
export function matchParentName(
	labels: string[],
	name: string
):
	| { kind: 'found'; label: string }
	| { kind: 'none' }
	| { kind: 'ambiguous'; labels: string[]; identical: boolean } {
	const wanted = name.trim().toLowerCase();

	// Most specific first, so a name that IS one row's whole label is never read
	// as the heading of another's. Only labels matched the same way compete: an
	// exact hit settles it even when a second label's heading also begins that way.
	for (const how of ['exact', 'expanded', 'heading'] as const) {
		const hits = labels.filter((label) => labelAnswersTo(label, wanted) === how);
		if (hits.length === 0) continue;

		// Two rows the one name reaches. Picking the first would be a coin toss the
		// caller cannot see the result of, so this refuses — and says which two,
		// because what settles it differs: identical labels need the applicant to
		// tell them apart, where a shared heading only needs the caller to say more
		// of it.
		if (hits.length > 1) {
			return {
				kind: 'ambiguous',
				labels: hits,
				identical: new Set(hits.map((label) => label.trim().toLowerCase())).size === 1
			};
		}

		return { kind: 'found', label: hits[0] };
	}

	return { kind: 'none' };
}

/**
 * What to tell a caller that named a parent nothing answers to.
 *
 * One copy, for the same reason the matcher is one copy: two refusals for one
 * rule drift, and the one an agent actually reads decides whether it retries
 * usefully or gives up.
 */
export function parentNameRefusal(
	match: { kind: 'none' } | { kind: 'ambiguous'; labels: string[]; identical: boolean },
	opts: { named: string; parentLabel: string; childLabel: string; available: string[] }
): string {
	if (match.kind === 'ambiguous') {
		return match.identical
			? `More than one of their ${opts.parentLabel} entries is called "${opts.named}" and ` +
					`nothing tells them apart, so this would have to guess which. They read the ` +
					`same on the page as well — giving one of them a distinguishing name or note ` +
					`is what separates them here.`
			: `"${opts.named}" is the start of more than one of their ${opts.parentLabel} ` +
					`entries: ${match.labels.join(', ')}. Name the one you mean in full.`;
	}

	return opts.available.length > 0
		? `There is no ${opts.parentLabel} called "${opts.named}". They have: ${opts.available.join(', ')}.`
		: `There is no ${opts.parentLabel} to file a ${opts.childLabel} under yet — one has to be created first.`;
}

async function findParentNamed(
	resource: ProfileResource,
	actor: ProfileActor,
	name: string
): Promise<ParentMatch> {
	if (resource.owner.via !== 'parent') return { kind: 'none' };

	const parents = await readOwnedRows(resource.owner.parent, actor);
	const parent = resourceFor(resource.owner.parent);
	const labelled = parents.map((row) => ({ row, label: parent.rowLabel(row) }));

	const match = matchParentName(
		labelled.map((entry) => entry.label),
		name
	);
	if (match.kind !== 'found') return match;

	// Safe by construction: two rows carrying the label that won would have come
	// back ambiguous rather than found.
	const hit = labelled.find((entry) => entry.label === match.label);
	return hit ? { kind: 'found', id: hit.row.id, label: hit.label } : { kind: 'none' };
}

/**
 * "Backend, Frontend or Databases" — what a refusal has to say to be actionable.
 *
 * Exported because a refusal is not the only place these have to appear. Every
 * parent-owned field's contract tells the caller to name one "exactly as one of
 * the groups listed below", and whichever surface renders that sentence owes it
 * a list. This is the one that can be trusted to match: it reads the same rows
 * through the same `rowLabel` as `findParentNamed`, so a label printed from here
 * is a label that resolves. A surface building its own list from `name` columns
 * would print `Backend` where the matcher wants `Backend (Python / Django)`.
 */
export async function parentNames(
	resource: ProfileResource,
	actor: ProfileActor
): Promise<string[]> {
	if (resource.owner.via !== 'parent') return [];
	const parent = resourceFor(resource.owner.parent);
	return (await readOwnedRows(resource.owner.parent, actor)).map((row) => parent.rowLabel(row));
}

/** The property a row carries its owner under: the parent's key, or `profile_id`. */
function ownerKey(resource: ProfileResource): string {
	return resource.owner.via === 'parent' ? resource.owner.key : 'profile_id';
}

/** The name field a parent-owned section carries, or null for the eight that have none. */
function parentField(resource: ProfileResource): string | null {
	return resource.owner.via === 'parent' ? resource.owner.nameField : null;
}

/** A patch with the parent's name taken out, leaving only real columns. */
function withoutParentField(
	resource: ProfileResource,
	values: Record<string, unknown>
): Record<string, unknown> {
	const field = parentField(resource);
	if (!field) return values;
	return Object.fromEntries(Object.entries(values).filter(([name]) => name !== field));
}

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

function refuse(
	reason: WriteRefusal,
	error: string
): { ok: false; reason: WriteRefusal; error: string } {
	return { ok: false, reason, error };
}

export function resourceFor(name: ProfileResourceName): ProfileResource {
	return PROFILE_RESOURCES[name];
}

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
async function logChange(
	actor: ProfileActor,
	action: string,
	target: { id: number; label: string },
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
async function findOwnedRow(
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

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Run the declared schema, then the required-field rule the schema cannot
 * express.
 *
 * The schemas mark identity fields `.optional()` so a partial patch may leave
 * them out, which means the schema alone cannot tell "not mentioned" from
 * "cleared". `mustBeComplete` is what separates them: a create needs every
 * required field, an update only needs the ones it actually mentions to be
 * non-empty.
 */
export function validatePatch(
	name: ProfileResourceName,
	input: Record<string, unknown>,
	mustBeComplete = false
): WriteResult<{ values: Record<string, unknown> }> {
	return validate(resourceFor(name), input, mustBeComplete);
}

function validate(
	resource: ProfileResource,
	input: Record<string, unknown>,
	mustBeComplete: boolean
): WriteResult<{ values: Record<string, unknown> }> {
	const parsed = resource.schema.safeParse(input);
	if (!parsed.success) {
		return refuse('invalid', formatZodError(parsed.error as z.ZodError));
	}

	const coerced = coerceFields(fieldKinds(resource), parsed.data as Record<string, unknown>);
	if (!coerced.ok) return refuse('invalid', coerced.error);

	// A declared vocabulary that nothing checks is a lie the next reader
	// believes — and the model reading it in a contract is the next reader.
	for (const [field, spec] of Object.entries(resource.fields)) {
		if (!spec.allowed || !(field in coerced.values)) continue;
		const value = coerced.values[field];
		if (value === null || spec.allowed.includes(String(value))) continue;
		return refuse('invalid', `${labelFor(field)} must be one of: ${spec.allowed.join(', ')}`);
	}

	for (const field of resource.required) {
		const mentioned = field in coerced.values;
		if (!mentioned) {
			if (mustBeComplete) return refuse('invalid', `${labelFor(field)} is required`);
			continue;
		}
		if (coerced.values[field] === null) {
			return refuse('invalid', `${labelFor(field)} is required`);
		}
	}

	return { ok: true, values: coerced.values };
}

/** Turn a column name into something worth showing a person: `author_position` → `Author position`. */
function labelFor(field: string): string {
	return capitalize(field.replace(/_/g, ' '));
}

/**
 * Substitute an empty string wherever the database refuses null.
 *
 * `absent` is what a create needs and an update must not do: a create has to
 * supply every non-nullable column, because these have no default and the
 * insert would fail on the ones the form never showed. An update supplies only
 * what it was given, so a column it did not mention keeps whatever it holds.
 */
function withoutNulls(
	resource: ProfileResource,
	values: Record<string, unknown>,
	absent: 'fill' | 'leave'
): Record<string, unknown> {
	const filled = { ...values };

	for (const column of resource.notNullColumns) {
		const mentioned = column in filled;
		if (!mentioned && absent === 'leave') continue;
		if (filled[column] === null || !mentioned) filled[column] = '';
	}

	return filled;
}

/**
 * Where a new row's `sort` goes.
 *
 * `unsorted` is not "no opinion" — it is the opinion that this list is ordered
 * by date until someone drags something, and a create must not be the thing
 * that flips it to manual.
 */
async function nextSort(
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
 * Create a row in one of the profile's sections.
 *
 * `hidden` creates it already off every document: the same `!resume` + `!cv`
 * pair `setRowVisible` writes, set in the insert itself. Hiding it afterwards
 * would be a second write, and a failed second write leaves the entry printing
 * on every CV. It would also set `date_updated`, which the undo of an add reads
 * as "changed since it was added" and refuses.
 */
export async function createRow(
	name: ProfileResourceName,
	actor: ProfileActor,
	input: Record<string, unknown>,
	opts: { hidden?: boolean } = {}
): Promise<WriteResult<{ id: number; row: SectionRow }>> {
	const resource = resourceFor(name);

	// The same refusal `setRowVisible` gives, and for the same reason: four
	// sections print unfiltered, so a hidden entry there would print anyway.
	if (opts.hidden && !isHideable(name)) {
		return refuse(
			'invalid',
			`A ${resource.label} cannot be hidden — nothing filters this section on a document.`
		);
	}

	// Before the validation rather than after it, so a caller that pointed at the
	// parent by id satisfies the required name without having to know the label.
	// `required` holds the nameField for every parent-owned section — that is what
	// makes "a row filed nowhere" impossible — and an id is a better answer to
	// that requirement than a string the caller would have had to look up.
	const parent = await resolveParent(resource, actor, input);
	if (!parent.ok) return parent;

	const checked = validate(
		resource,
		parent.label ? { ...input, [parentField(resource) as string]: parent.label } : input,
		true
	);
	if (!checked.ok) return checked;

	// Merged into whatever tags the caller sent, so a per-version tag survives.
	// A section that starts off the documents does so unless the caller already
	// said where the row prints.
	const callerTags = (checked.values.tags as string[] | null | undefined) ?? null;
	const startsOff =
		opts.hidden || (resource.startsOffDocuments === true && !namesDocumentTemplate(callerTags));
	const values = startsOff
		? {
				...checked.values,
				tags: setProfileOnly((checked.values.tags as string[] | null) ?? null, true)
			}
		: checked.values;

	const [created] = await db
		.insert(resource.table)
		.values({
			...resource.insertDefaults,
			...withoutNulls(resource, withoutParentField(resource, values), 'fill'),
			[ownerKey(resource)]: parent.id ?? actor.profileId,
			sort: await nextSort(resource, actor, parent.id),
			// Written where the column exists, skipped where it doesn't — three of
			// the child collections never grew one. It decides nothing either way
			// (see HIDEABLE_RESOURCES); what it must not do is fail an insert on a
			// table that has no such column.
			...(resource.table.status ? { status: 'published' } : {}),
			date_created: new Date()
		})
		.returning();

	await touchProfile(actor.profileId);
	afterQualificationWrite(name, actor.profileId);

	const row = withParentName(resource, created as unknown as SectionRow, parent.label);
	// No before-image, because there was no row. The history says one appeared
	// and what it said, which is all an undo of an add needs: its reverse is the
	// row's removal, not a value put back. See `addCapability`'s `revert` — the
	// feed resolves this entry through the capability registry whoever wrote it,
	// so a person's add undoes the same way the assistant's does.
	await logChange(
		actor,
		`add_${name}`,
		{ id: Number(row.id), label: resource.rowLabel(row) },
		values,
		{}
	);

	return { ok: true, id: Number(row.id), row };
}

/**
 * The parent a patch points at, by id or by name, or the refusal to hand back.
 *
 * `{ id: undefined }` for a profile-owned section and for a patch that mentions
 * neither — both mean "nothing to move", which is the common case and not a
 * decision.
 *
 * ## Two ways in, because the two callers have different things to give
 *
 * The name came first and exists for the assistant: a model cannot produce a row
 * id it has never been told, and a wrong id is a write into someone else's shape
 * of the profile where a wrong name is a refusal that lists what does exist.
 *
 * A UI is the opposite. It rendered the row, so it holds the id, and making it
 * send a label instead adds a lookup that can *fail*: two roles with the same
 * title at the same employer resolve to 'ambiguous', and the projects editor
 * would refuse to add a project for a reason about neither. Given the id, the
 * ownership question is the same one — read the row as the actor, and it is
 * theirs or it is not.
 *
 * The id wins where both are present. It is the more specific of the two and the
 * one that cannot be ambiguous.
 */
async function resolveParent(
	resource: ProfileResource,
	actor: ProfileActor,
	values: Record<string, unknown>
): Promise<
	{ ok: true; id?: number; label?: string } | { ok: false; reason: WriteRefusal; error: string }
> {
	if (resource.owner.via !== 'parent') return { ok: true };
	const { key, parent: parentName } = resource.owner;

	const pointed = values[key];
	if (pointed !== null && pointed !== undefined && String(pointed).trim() !== '') {
		const id = Number(pointed);
		if (!Number.isInteger(id)) {
			return refuse('invalid', `${labelFor(key)} must be a row id.`);
		}
		const row = await readOwnedRow(parentName, actor, id);
		// Missing and not-theirs give the same answer, the way every read here
		// does: a caller who does not own a row learns nothing about whether it
		// exists.
		if (!row) return refuse('not_found', `${capitalize(resourceFor(parentName).label)} not found`);
		return { ok: true, id, label: resourceFor(parentName).rowLabel(row) };
	}

	const field = resource.owner.nameField;
	if (!(field in values)) return { ok: true };

	// Named by the parent section's own label, never "group". Six sections reach
	// their profile through a parent now and only one of them is a group of
	// skills; a project told it needs a group is being told the wrong noun about
	// the right problem.
	const parentLabel = resourceFor(resource.owner.parent).label;

	const named = values[field];
	if (named === null || String(named).trim() === '') {
		return refuse(
			'invalid',
			`A ${resource.label} has to belong to a ${parentLabel}; name the one it belongs to.`
		);
	}

	const found = await findParentNamed(resource, actor, String(named));
	if (found.kind === 'found') return { ok: true, id: found.id, label: found.label };

	// The list is only read for the refusal, and only when there is one to build:
	// an ambiguous match already carries the labels it could not choose between.
	return refuse(
		'invalid',
		parentNameRefusal(found, {
			named: String(named),
			parentLabel,
			childLabel: resource.label,
			available: found.kind === 'none' ? await parentNames(resource, actor) : []
		})
	);
}

/**
 * The value as it would be compared, so a column and a wire value can agree.
 *
 * Only dates need it: a date column reads back as a Date where a JSON body
 * carries "YYYY-MM-DD", and the two spell the same day.
 */
function comparableStored(value: unknown): unknown {
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	return value ?? null;
}

function sameStored(a: unknown, b: unknown): boolean {
	const x = comparableStored(a);
	const y = comparableStored(b);
	if (Array.isArray(x) || Array.isArray(y)) {
		if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
		return x.every((value, index) => sameStored(value, y[index]));
	}
	return x === y;
}

/**
 * Change some of a row's fields, leaving the rest alone.
 *
 * `previous` holds what the written fields contained immediately before, read
 * inside this call rather than by the caller beforehand — a caller reading it
 * first would record a before-image from before its own authorize round trip,
 * which is exactly the window in which it goes stale. Only the written fields
 * appear in it, so it pairs one-for-one with the patch and can be replayed as
 * an undo. Nothing consumes it yet; the edit log in Phase 4 is what it is for,
 * and capturing it here is what makes that phase a reader rather than a rewrite.
 *
 * ## `expected` — what the caller believed it was changing
 *
 * An editor that saves as you type holds one answer to "what does the server
 * have", taken when the page loaded, and never asks again. Everything it
 * decides is measured against that: which fields to send, and whether a field
 * counts as touched at all. The moment anything writes from somewhere else the
 * baseline is wrong, and the tab's next save puts its page-load copy back —
 * silently, because from the tab's side nothing failed.
 *
 * That is not a hypothetical. It is what Tier 2 approval runs into by
 * construction: approval deliberately happens on a *different* surface from the
 * editor, and the editor is the surface most likely to still be open. Two
 * devices, and the edit log's own undo, are the same shape.
 *
 * So a caller may say what it thought each field held. Any of them that no
 * longer holds it means the row moved underneath, and the write is refused
 * rather than applied — the caller reloads and decides again with the truth in
 * front of it. Compared per field and only across the fields being written, so
 * two people editing different parts of one row never collide.
 *
 * Optional on purpose. An agent writing through a capability has no page-load
 * baseline and nothing to be stale about, and requiring one would make every
 * such write invent a value it does not have. A caller that omits it gets
 * exactly the old behaviour; a caller that sends it cannot clobber.
 */
export async function updateRow(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number,
	input: Record<string, unknown>,
	opts: { expected?: Record<string, unknown> } = {}
): Promise<WriteResult<{ previous: Record<string, unknown> }>> {
	const resource = resourceFor(name);

	const found = await findOwnedRow(resource, actor, id);
	if (!found.ok) return found;

	const checked = validate(resource, input, false);
	if (!checked.ok) return checked;

	// An empty patch is not an error, but it should not bump date_updated
	// either: a no-op save that moves the profile's clock tells the matcher and
	// the tailored-document notice that something changed when nothing did.
	const written = Object.keys(checked.values);
	if (written.length === 0) return { ok: true, previous: {} };

	const previous = Object.fromEntries(written.map((field) => [field, found.row[field] ?? null]));

	// Coerced through the same validate the patch went through, so the two sides
	// are compared in the shape the column stores rather than the shape JSON
	// carries — "155" and 155 are the same baseline.
	if (opts.expected) {
		const baseline = validate(resource, opts.expected, false);
		if (!baseline.ok) return baseline;

		const moved = written.filter(
			(field) => field in baseline.values && !sameStored(found.row[field], baseline.values[field])
		);
		if (moved.length > 0) {
			return refuse(
				'conflict',
				`${moved.map(labelFor).join(', ')} changed somewhere else since this was loaded. ` +
					`Reload to see the current value before saving over it.`
			);
		}
	}

	// A patch pointing at a different parent MOVES the row. Its `sort` goes to the
	// end of the group it lands in rather than travelling with it: the number
	// meant a position among its old siblings, and carried over it collides with
	// whatever already holds that position in the new group.
	//
	// Read from the raw input, not the validated values: an id is not one of the
	// section's declared fields, so the schema strips it before this would see it.
	const parent = await resolveParent(resource, actor, { ...input, ...checked.values });
	if (!parent.ok) return parent;
	const moved =
		parent.id !== undefined && parent.id !== Number(found.row[ownerKey(resource)])
			? { [ownerKey(resource)]: parent.id, sort: await nextSort(resource, actor, parent.id) }
			: {};

	await db
		.update(resource.table)
		.set({
			...withoutNulls(resource, withoutParentField(resource, checked.values), 'leave'),
			...moved,
			date_updated: new Date()
		})
		.where(eq(resource.table.id, id));

	await touchProfile(actor.profileId);
	afterQualificationWrite(name, actor.profileId);

	// The same action name a proposal writes, because it is the same write and
	// undoes the same way: one history, whoever made the change.
	await logChange(
		actor,
		`edit_${name}`,
		{ id, label: resource.rowLabel(found.row) },
		checked.values,
		previous
	);

	return { ok: true, previous };
}

/**
 * Take a row off every document without destroying it.
 *
 * This is what the assistant gets instead of `deleteRow`. A proposal card is a
 * thing a person accepts in one click, and a delete is not recoverable from the
 * before-image: `previous` holds columns, and a work experience owns
 * achievements, technologies and projects across four tables that go with it.
 * An accepted mistake should cost a click to undo, not a retyping. An agent over
 * MCP can ask for a delete as well, for an entry the applicant wants gone rather
 * than hidden, and that request is built so it is not one click to accept: see
 * `delete-capabilities.ts`.
 *
 * ## It used to write `status`, and that did nothing
 *
 * The first version set `status` to `'draft'` on the stated grounds that
 * "exports and CVs render only `published`". They do not. `status` defaults to
 * `'draft'` on every section table, `resume/apply-diff.ts` writes `'draft'` for
 * every row it imports and never promotes them, and nothing anywhere filters a
 * section row on it — 30 of 73 work experiences and 12 of 24 languages on the
 * dev database sit at `'draft'` and print on every document. So the write
 * succeeded, the assistant reported the entry hidden, and it went on appearing
 * everywhere. A capability that lies is worse than one that refuses.
 *
 * What actually decides visibility is `tags`, through
 * `ProfileDisplay/profile-filter.ts`. `setProfileOnly` writes the `!resume` +
 * `!cv` pair that holds an item back from every base template, and it leaves
 * per-version tags alone — so an entry tagged onto one tailored version keeps
 * that tag and comes back to exactly its old state when un-hidden.
 *
 * Only the sections in HIDEABLE_RESOURCES have that mechanism; the rest are
 * rendered unfiltered and are refused here rather than written pointlessly.
 * See the note on HIDEABLE_RESOURCES for the whole picture.
 */
export async function setRowVisible(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number,
	visible: boolean
): Promise<WriteResult<{ row: SectionRow; wasVisible: boolean }>> {
	const resource = resourceFor(name);

	// Re-checked here even though no `hide_*` capability exists for these
	// sections: `apply` is what writes, and a write path that is only correct
	// because of what its caller did is one refactor away from not being.
	if (!isHideable(name)) {
		return refuse(
			'invalid',
			`A ${resource.label} cannot be hidden — nothing filters this section on a document.`
		);
	}

	const found = await findOwnedRow(resource, actor, id);
	if (!found.ok) return found;

	const tags = (found.row.tags ?? null) as string[] | null;
	const wasVisible = !isHiddenFromDocuments(tags);

	// Already there is not an error, but it must not bump date_updated either:
	// see updateRow on why a no-op that moves the profile's clock lies to the
	// matcher and to the tailored-document notice.
	if (wasVisible === visible) return { ok: true, row: found.row, wasVisible };

	const next = setProfileOnly(tags, !visible);

	await db
		.update(resource.table)
		// Empty normalises to null, the way every other tag writer here leaves it.
		.set({ tags: next.length > 0 ? next : null, date_updated: new Date() })
		.where(eq(resource.table.id, id));

	await touchProfile(actor.profileId);

	// One column, two capabilities: `hide_*` and `show_*` each log under their
	// own name, and logging an un-hide as a hide would print the wrong verb in
	// the history for a thing the user did.
	await logChange(
		actor,
		visible ? `show_${name}` : `hide_${name}`,
		{ id, label: resource.rowLabel(found.row) },
		{ tags: next.length > 0 ? next : null },
		{ tags }
	);

	return { ok: true, row: found.row, wasVisible };
}

/**
 * Put a row's tags back exactly as they were — the undo counterpart of
 * `setRowVisible`.
 *
 * Exact rather than derived. `setProfileOnly(tags, true)` is a *merge*, so
 * un-hiding through it lifts both base-template exclusions and would take a
 * `!resume` the applicant set by hand along with the one the assistant wrote.
 * The edit log recorded the array that was there; writing that array back is
 * the only restore that means "the way it was".
 *
 * Which also means it overwrites anything that happened since, the way every
 * undo does. The feed shows when the change was made and what it would restore,
 * and that is where the user decides.
 */
export async function setRowTags(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number,
	tags: string[] | null
): Promise<WriteAck> {
	const resource = resourceFor(name);
	if (!isHideable(name)) {
		return refuse('invalid', `A ${resource.label} carries no document tags.`);
	}

	const found = await findOwnedRow(resource, actor, id);
	if (!found.ok) return found;

	await db
		.update(resource.table)
		.set({ tags: tags && tags.length > 0 ? tags : null, date_updated: new Date() })
		.where(eq(resource.table.id, id));

	await touchProfile(actor.profileId);

	return { ok: true };
}

/**
 * Remove a row for good.
 *
 * Hard delete. The chat gets `setRowVisible` instead, for the reason recorded
 * there; an agent over MCP can only ask for this, and the applicant confirms it
 * twice (`delete-capabilities.ts`).
 */
export async function deleteRow(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number
): Promise<WriteResult<{ row: SectionRow }>> {
	const resource = resourceFor(name);

	const found = await findOwnedRow(resource, actor, id);
	if (!found.ok) return found;

	await db.delete(resource.table).where(eq(resource.table.id, id));
	await touchProfile(actor.profileId);
	afterQualificationWrite(name, actor.profileId);
	await reapOwnedFiles(resource, found.row);

	// The whole row as the before-image, even though nothing here can put it
	// back: what it buys is an answer to "where did that go", which is the
	// question a history is asked about a deletion. See `delete-capabilities.ts`
	// for why there is no undo.
	await logChange(
		actor,
		`delete_${name}`,
		{ id, label: resource.rowLabel(found.row) },
		{},
		found.row as unknown as Record<string, unknown>
	);

	return { ok: true, row: found.row };
}

/**
 * The files a deleted row owned (see `ownedFiles`), gone with it.
 *
 * After the delete and never before: `reapFileRefs` removes a file only once
 * nothing references it, so reaping first would find the row still pointing
 * at it and keep it forever. A failure here is logged, not thrown. The row is
 * already gone, a caller told otherwise would try again against nothing, and
 * the orphan sweep collects what is left.
 */
async function reapOwnedFiles(resource: ProfileResource, row: SectionRow): Promise<void> {
	const fileIds = (resource.ownedFiles ?? [])
		.map((column) => row[column])
		.filter((value): value is string => typeof value === 'string' && value !== '');
	if (fileIds.length === 0) return;

	try {
		const { failures } = await reapFileRefs({ fileIds, mediaPaths: [] });
		for (const failure of failures) {
			console.warn(`[write] could not unlink ${failure.path}: ${failure.error}`);
		}
	} catch (err) {
		console.warn(`[write] could not reap the files of a deleted ${resource.label}:`, err);
	}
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
