/**
 * Which entry a new or moved one goes under, by id or by name.
 */
import type { ProfileResource } from '../resources';
import {
	type ProfileActor,
	resourceFor,
	type WriteRefusal,
	refuse,
	labelFor,
	capitalize
} from './types';
import { readOwnedRows, readOwnedRow } from './rows';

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
export function ownerKey(resource: ProfileResource): string {
	return resource.owner.via === 'parent' ? resource.owner.key : 'profile_id';
}

/** The name field a parent-owned section carries, or null for the eight that have none. */
export function parentField(resource: ProfileResource): string | null {
	return resource.owner.via === 'parent' ? resource.owner.nameField : null;
}

/** A patch with the parent's name taken out, leaving only real columns. */
export function withoutParentField(
	resource: ProfileResource,
	values: Record<string, unknown>
): Record<string, unknown> {
	const field = parentField(resource);
	if (!field) return values;
	return Object.fromEntries(Object.entries(values).filter(([name]) => name !== field));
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
export async function resolveParent(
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
