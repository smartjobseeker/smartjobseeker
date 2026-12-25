/**
 * The rows a capability can target, and what sits under and above them.
 */
import {
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName,
	type SectionRow
} from '#lib/server/profile/resources.ts';
import { readOwnedRow, readOwnedRows } from '#lib/server/profile/write.ts';
import type { CapabilityActor, CapabilityTarget } from '../capabilities';
import type { ContextEntity } from '../generation-context';

/**
 * The sections between this one and the profile, nearest first.
 *
 * A role's projects are one away, a project's technologies two. Both are
 * "part of" the role whose page the user is on, and that is the relation the
 * two functions below need: which rows a page is about, and whether a verb
 * belongs on it at all.
 */
export function ancestorsOf(name: ProfileResourceName): ProfileResourceName[] {
	const { owner } = PROFILE_RESOURCES[name];
	return owner.via === 'parent' ? [owner.parent, ...ancestorsOf(owner.parent)] : [];
}

/**
 * The sections whose rows hang directly off this one.
 *
 * Direct children only, and that is not a shortcut: a grandchild hangs off a
 * child, so a row with no children has no descendants either. One level is the
 * whole answer to "would deleting this take anything with it".
 */
export function childSectionsOf(name: ProfileResourceName): ProfileResourceName[] {
	return PROFILE_RESOURCE_NAMES.filter((child) => {
		const { owner } = PROFILE_RESOURCES[child];
		return owner.via === 'parent' && owner.parent === name;
	});
}

/**
 * The sections that have gained a row under this one, named as the applicant
 * would recognise them.
 *
 * Asked against a fresh read rather than the log, because what matters is what
 * is hanging off the row *now* — a child added through the page leaves no
 * capability entry behind, and it would be taken by the cascade just the same.
 */
export async function childrenUnder(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<string[]> {
	const found: string[] = [];

	for (const child of childSectionsOf(name)) {
		const under = await idsUnder(child, { resource: name, id }, actor);
		if (under && under.size > 0) {
			found.push(`${under.size} ${PROFILE_RESOURCES[child].title.toLowerCase()}`);
		}
	}

	return found;
}

/**
 * How many rows of each section hang off this one, at any depth: a role's
 * achievements, technologies and projects, and those projects' technologies.
 *
 * For a request to delete the row, whose card has to say what the cascade takes
 * along. `childrenUnder` answers a different question (is anything there at
 * all) and stops at one level, which is enough for a refusal and not for a list.
 */
export async function descendantCounts(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<Array<{ resource: ProfileResourceName; count: number }>> {
	const counts: Array<{ resource: ProfileResourceName; count: number }> = [];

	const walk = async (section: ProfileResourceName): Promise<void> => {
		for (const child of childSectionsOf(section)) {
			const under = await idsUnder(child, { resource: name, id }, actor);
			if (under && under.size > 0) {
				counts.push({ resource: child, count: under.size });
				await walk(child);
			}
		}
	};

	await walk(name);
	return counts;
}

/**
 * The ids of this section's rows that are, or descend from, the row the page is
 * about — or null when the page is about something else entirely.
 *
 * Walks down from the entity rather than up from each row, so it costs one read
 * per level rather than one per row, and so the answer for a grandchild is the
 * intersection of two levels rather than a special case.
 */
async function idsUnder(
	name: ProfileResourceName,
	entity: { resource: ProfileResourceName; id: number },
	actor: CapabilityActor
): Promise<Set<number> | null> {
	if (name === entity.resource) return new Set([entity.id]);

	const { owner } = PROFILE_RESOURCES[name];
	if (owner.via !== 'parent') return null;

	const above = await idsUnder(owner.parent, entity, actor);
	if (!above) return null;

	const rows = await readOwnedRows(name, { profileId: actor.profileId });
	return new Set(
		rows.filter((row) => above.has(Number(row[owner.key]))).map((row) => Number(row.id))
	);
}

/**
 * Every row of this section the model may name here.
 *
 * On a page about one role, that is that role's projects — not every project on
 * the profile. Without this the list on /profile/work-experience/8 would be the
 * projects of all twelve roles, which is both the wrong offer (the user is
 * looking at one job) and, at a line each, most of what the page's capability
 * budget buys.
 *
 * A page about nothing in particular, or about an unrelated section, falls
 * through to the whole list — which is the behaviour every section had before
 * there were children.
 */
export async function rowsFor(
	name: ProfileResourceName,
	entity: ContextEntity | null,
	actor: CapabilityActor
): Promise<SectionRow[]> {
	const rows = await readOwnedRows(name, { profileId: actor.profileId });
	if (entity?.type !== 'profile_section') return rows;

	const allowed = await idsUnder(name, entity, actor);
	return allowed ? rows.filter((row) => allowed.has(Number(row.id))) : rows;
}

/** Read the row this capability is about, or null if it is gone or not theirs. */
export async function target(
	name: ProfileResourceName,
	id: number,
	actor: CapabilityActor
): Promise<{ row: SectionRow; target: CapabilityTarget } | null> {
	const row = await readOwnedRow(name, { profileId: actor.profileId }, id);
	if (!row) return null;
	return { row, target: targetFor(name, row) };
}

/**
 * A row as a capability target: its label, and — where the label says more than
 * the row does — the row's own name for the matcher to narrow on.
 */
export function targetFor(name: ProfileResourceName, row: SectionRow): CapabilityTarget {
	const resource = PROFILE_RESOURCES[name];
	return {
		id: row.id,
		label: resource.rowLabel(row),
		...(resource.shortLabel ? { match: resource.shortLabel(row) } : {})
	};
}
