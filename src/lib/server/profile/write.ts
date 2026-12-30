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
import { eq } from 'drizzle-orm';
import {
	isHiddenFromDocuments,
	namesDocumentTemplate,
	setProfileOnly
} from '#lib/profile-visibility.ts';
import { touchProfile } from './touch-profile';
import { refreshRequirementFitQuietly } from '#lib/server/jobs/requirement-fit.ts';
import { reapFileRefs } from '#lib/server/uploads/reap.ts';
import {
	isHideable,
	type ProfileResource,
	type ProfileResourceName,
	type SectionRow
} from './resources';
import {
	type ProfileActor,
	type WriteResult,
	resourceFor,
	refuse,
	labelFor,
	type WriteAck
} from './write/types';
import { withParentName, findOwnedRow } from './write/rows';
import { resolveParent, parentField, withoutParentField, ownerKey } from './write/parents';
import { validate, withoutNulls, sameStored } from './write/values';
import { logChange } from './write/change-log';
import { nextSort } from './write/order';

export {
	type ProfileActor,
	type WriteRefusal,
	type WriteResult,
	type WriteAck,
	resourceFor
} from './write/types';
export { actorForRow, readOwnedRow, readOwnedRows, countOwnedRows } from './write/rows';
export { matchParentName, parentNameRefusal, parentNames } from './write/parents';
export { validatePatch } from './write/values';
export { reorderRows, resetRowOrder } from './write/order';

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
 *
 * `saved` is for a form with a Save button: each save is a version of its own in
 * the history, where the saves of a field that saves as you type are grouped.
 */
export async function updateRow(
	name: ProfileResourceName,
	actor: ProfileActor,
	id: number,
	input: Record<string, unknown>,
	opts: { expected?: Record<string, unknown>; saved?: boolean } = {}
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
		{ id, label: resource.rowLabel(found.row), ...(opts.saved && { saved: true }) },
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
