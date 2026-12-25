/**
 * What a proposal has to pass besides its schema: its parent, and not being there already.
 */
import {
	PROFILE_RESOURCES,
	type FieldSpec,
	type ProfileResource,
	type ProfileResourceName,
	type SectionRow
} from '#lib/server/profile/resources.ts';
import {
	matchParentName,
	parentNameRefusal,
	readOwnedRow,
	readOwnedRows
} from '#lib/server/profile/write.ts';
import type { CapabilityActor, CapabilityDef } from '../capabilities';
import type { ContextEntity } from '../generation-context';
import { wireName, toColumns } from './names';
import { rowsFor } from './rows';

/** The wire name of the field naming this section's parent, or null. */
function parentWireField(resource: ProfileResource, name: ProfileResourceName): string | null {
	return resource.owner.via === 'parent' ? wireName(name, resource.owner.nameField) : null;
}

/**
 * The parent rows this section can be filed under, as names.
 *
 * Carried in `current` beside the values, which is what lets `validate` — which
 * is synchronous and has no database — refuse a group that does not exist. It
 * is read fresh on every turn and again inside `executeCapability`, so the list
 * a proposal is checked against is never the one it was written against.
 */
export async function parentLabels(
	resource: ProfileResource,
	actor: CapabilityActor,
	entity?: ContextEntity | null
): Promise<string[] | undefined> {
	if (resource.owner.via !== 'parent') return undefined;
	const parent = PROFILE_RESOURCES[resource.owner.parent];
	// Narrowed to the row the page is about, like the target list is. A page
	// about one role offering "file it under any of your eight jobs" is inviting
	// the wrong one, and it is also the single most expensive block on that page
	// — every role's projects, printed to answer a question about this role.
	const rows = await rowsFor(resource.owner.parent, entity ?? null, actor);
	return rows.map((row) => parent.rowLabel(row));
}

/** "One of Backend, Frontend or Databases" — the check and the message it produces. */
export function checkParent(
	resource: ProfileResource,
	name: ProfileResourceName,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const field = parentWireField(resource, name);
	if (!field || !(field in proposed)) return { ok: true };

	const groups = Array.isArray(current.parents) ? (current.parents as string[]) : null;
	// No list to check against is not a pass by omission: `apply` re-resolves the
	// name and refuses there too. It is a pass by *deferral*, and the only way to
	// reach it is a caller that did not read `current` first.
	if (!groups) return { ok: true };

	// The same matcher the write layer resolves with, not a second reading of the
	// same rule. While this compared labels itself it was the stricter of the two,
	// so it — not `findParentNamed` — decided what a name could reach, and a
	// caller sending the heading it had just read off the row was refused here
	// with the answer sitting in the list the refusal printed.
	const named = String(proposed[field] ?? '');
	const match = matchParentName(groups, named);
	if (match.kind === 'found') return { ok: true };

	const parent = PROFILE_RESOURCES[(resource.owner as { parent: ProfileResourceName }).parent];
	return {
		ok: false,
		error: parentNameRefusal(match, {
			named,
			parentLabel: parent.label,
			childLabel: resource.label,
			available: groups
		})
	};
}

/**
 * How a stored request keeps hold of the parent its fields name, for a section
 * filed under one. Undefined for the sections that are not. See
 * `CapabilityDef.parent` for why a name alone is not enough.
 *
 * `resolve` is the third reader of "which row does this name mean", after
 * `checkParent` above and the write layer's own. All three match through
 * `matchParentName` against the parent's `rowLabel`, so the row remembered here
 * is the row the write would have reached.
 *
 * `follow` hands the name back as the row's label in full, which the matcher
 * reads as an exact hit. Two parents with the same label are still refused
 * there, and rightly: the id says which one was meant, but nothing downstream
 * of a name can tell them apart, and the refusal says so.
 *
 * `verb` finishes "the role this was to be …": an add is added to its parent,
 * an edit is moved to it.
 */
export function parentHold(
	name: ProfileResourceName,
	verb: 'added to' | 'moved to'
): CapabilityDef['parent'] {
	const resource = PROFILE_RESOURCES[name];
	if (resource.owner.via !== 'parent') return undefined;

	const parentName = resource.owner.parent;
	const parent = PROFILE_RESOURCES[parentName];
	const field = wireName(name, resource.owner.nameField);

	return {
		resolve: async (fields, actor) => {
			const named = fields[field];
			if (typeof named !== 'string' || named.trim() === '') return null;

			const rows = await readOwnedRows(parentName, { profileId: actor.profileId });
			const labelled = rows.map((row) => ({ id: Number(row.id), label: parent.rowLabel(row) }));
			const match = matchParentName(
				labelled.map((entry) => entry.label),
				named
			);
			if (match.kind !== 'found') return null;

			return labelled.find((entry) => entry.label === match.label)?.id ?? null;
		},

		follow: async (fields, parentId, actor) => {
			// A request that never named a parent has none to follow.
			if (!(field in fields)) return { ok: true, fields };

			// Read against the actor, like every other row here: the id came out of
			// a stored request, and a stored request is not trusted on the way back.
			const row = await readOwnedRow(parentName, { profileId: actor.profileId }, parentId);
			if (!row) {
				return {
					ok: false,
					error: `The ${parent.label} this was to be ${verb} is no longer there.`
				};
			}
			return { ok: true, fields: { ...fields, [field]: parent.rowLabel(row) } };
		}
	};
}

/**
 * Refuse an add of an entry the model was just shown it already has.
 *
 * ## Why prose was not enough
 *
 * The add contract already ends with the inventory and "do not propose a
 * duplicate of anything already in one". That instruction lost an argument it
 * should have won: asked to revise a project it had proposed one turn earlier
 * and the user had accepted, the assistant proposed adding it again — with the
 * duplicate name sitting first in that very list, and first in the edit verb's
 * target list a few hundred characters above it. Two copies of one project,
 * differing only in wording, on every document.
 *
 * The cause is fixed elsewhere (a turn's proposals now come back with their
 * outcome, so "you already added that" is a fact in the transcript rather than
 * something to infer from a list). This is the floor under it: the same rule
 * the contract states, enforced where a refusal is possible instead of asked
 * for where it can only be obeyed.
 *
 * ## Where the comparison comes from
 *
 * The labels — the exact strings the model was shown — rather than a column
 * chosen per section. Sections name themselves differently (`name` here,
 * `description` there, `area` and `institution` joined), and `rowLabel` is
 * already the one place that knows which; comparing anything else would be a
 * second answer to a question the declaration has settled. It also keeps the
 * check honest about what it is: not "is this the same entry" — nothing here
 * can know that — but "did you propose a duplicate of a line in the list",
 * which is what was asked of the model in words.
 *
 * ## Two entries sharing a truncated label are not a duplicate
 *
 * `short()` cuts a label at 60 characters, so an achievement's label is the
 * head of its description and two unrelated achievements can open identically.
 * A truncated label is a prefix, and a prefix match is not an identity, so a
 * refusal is only issued when neither side was cut. That leaves the long-text
 * sections unguarded here, which is the correct amount of guarding available
 * from the data this has — and they are also the sections where a genuine
 * second entry is most likely.
 *
 * Nothing is refused when there is no inventory to check against, the same way
 * `checkParent` passes when it has no list: both are deferrals, not exemptions.
 */
export function checkDuplicate(
	resource: ProfileResource,
	name: ProfileResourceName,
	allowed: Record<string, FieldSpec>,
	proposed: Record<string, unknown>,
	current: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
	const grouped = current.existingByGroup as Record<string, string[]> | undefined;
	const flat = Array.isArray(current.existing) ? (current.existing as string[]) : null;
	if (!grouped && !flat) return { ok: true };

	// The row this proposal would produce, labelled by whichever function built
	// the list it is being compared against — the grouped inventory prints short
	// labels, because a row's group is already the line it sits on.
	const row = toColumns(name, allowed, proposed) as unknown as SectionRow;
	const label = grouped ? (resource.shortLabel ?? resource.rowLabel)(row) : resource.rowLabel(row);
	if (label.trim() === '' || label.endsWith('…')) return { ok: true };

	const parentField = parentWireField(resource, name);
	const group = grouped
		? Object.keys(grouped).find(
				(key) =>
					key.trim().toLowerCase() ===
					String(proposed[parentField ?? ''] ?? '')
						.trim()
						.toLowerCase()
			)
		: null;
	const existing = grouped ? (group ? (grouped[group] ?? []) : []) : (flat ?? []);

	const match = existing.find(
		(entry) => !entry.endsWith('…') && entry.trim().toLowerCase() === label.trim().toLowerCase()
	);
	if (!match) return { ok: true };

	// Addressed to both readers this reaches. It is shown to the user, under the
	// reply that promised them the change (see renderDropNotice), and it is
	// stored with that reply — so it is also what the model reads next turn,
	// where "correct that one" is the move it has a capability for.
	//
	// No full stop at the end: `renderDropNotice` adds one. Every other refusal
	// in this layer is written the same way, bar `checkParent`, which is where
	// the stray ".." in the drop notice comes from.
	return {
		ok: false,
		error:
			`"${match}" is already ${group ? `a ${resource.label} under ${group}` : `in their ${resource.title.toLowerCase()}`}. ` +
			`Propose a correction to that one instead of adding a second copy — ` +
			`if it really is a separate entry, it can be added from the page itself`
	};
}
