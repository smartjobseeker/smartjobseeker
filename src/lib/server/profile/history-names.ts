/**
 * What the change log calls an item, after its history is cleared.
 *
 * A record names the item by its own text: a role by its position and employer,
 * a highlight by its first line. What is filed under an item carries that name
 * too ("Go — Harbour master at Acme Corp"). So a text cleared from the log would
 * still be read there as a name, and the records take the present name instead.
 *
 * Records of something deleted keep theirs: what was deleted stays on record.
 */
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import {
	agent_message_proposals,
	agent_messages,
	capability_edits,
	capability_requests
} from '#lib/server/db/schema.ts';
import type { Transaction } from './change-log';
import type { HistoryItem } from './overlay-history';
import {
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName,
	type SectionRow
} from './resources';
import { readOwnedRow, readOwnedRows } from './write';

type Values = Record<string, unknown>;
type Target = { id: number; label: string };

/** The present names of one item and of everything under it, by section and id. */
export type PresentNames = Map<ProfileResourceName, Map<number, { label: string; name: string }>>;

/** Null when the field is no part of the item's name, so no record has it there. */
export async function presentNames(item: HistoryItem, field: string): Promise<PresentNames | null> {
	if (!Object.hasOwn(PROFILE_RESOURCES, item.entity)) return null;
	const section = item.entity as ProfileResourceName;
	const actor = { profileId: item.profileId };
	const row = await readOwnedRow(section, actor, item.id);
	if (!row) return null;

	const labelWith = (value: string) =>
		PROFILE_RESOURCES[section].rowLabel({ ...row, [field]: value } as SectionRow);
	if (labelWith('a') === labelWith('b')) return null;

	const names: PresentNames = new Map();
	const add = async (name: ProfileResourceName, rows: SectionRow[]) => {
		const { rowLabel, shortLabel } = PROFILE_RESOURCES[name];
		names.set(
			name,
			new Map(
				rows.map((r) => [Number(r.id), { label: rowLabel(r), name: (shortLabel ?? rowLabel)(r) }])
			)
		);
		const ids = new Set(rows.map((r) => Number(r.id)));
		for (const child of PROFILE_RESOURCE_NAMES) {
			const { owner } = PROFILE_RESOURCES[child];
			if (owner.via !== 'parent' || owner.parent !== name) continue;
			const under = await readOwnedRows(child, actor);
			await add(
				child,
				under.filter((r) => ids.has(Number(r[owner.key])))
			);
		}
	};
	await add(section, [row]);
	return names;
}

function split(capability: string): [verb: string, section: ProfileResourceName] {
	const at = capability.indexOf('_');
	return [capability.slice(0, at), capability.slice(at + 1) as ProfileResourceName];
}

/** The records about these sections, whatever was done to them. */
function about(column: PgColumn, names: PresentNames): SQL {
	const sections = sql.join(
		[...names.keys()].map((name) => sql`${name}`),
		sql`, `
	);
	return sql`substring(${column} from position('_' in ${column}) + 1) in (${sections})`;
}

/**
 * Give every record of these items their present name. `oldTexts` is what the
 * cleared field used to say, since a record can name a parent by that alone.
 */
export async function renameInHistory(
	tx: Transaction,
	item: HistoryItem,
	names: PresentNames,
	oldTexts: string[]
): Promise<void> {
	const edits = await tx
		.select()
		.from(capability_edits)
		.where(
			and(
				eq(capability_edits.profile_id, item.profileId),
				about(capability_edits.capability, names)
			)
		);
	const requests = await tx
		.select()
		.from(capability_requests)
		.where(
			and(
				eq(capability_requests.profile_id, item.profileId),
				about(capability_requests.capability, names)
			)
		);
	const proposals = await tx
		.select({ proposal: agent_message_proposals })
		.from(agent_message_proposals)
		.innerJoin(agent_messages, eq(agent_message_proposals.message_id, agent_messages.id))
		.where(
			and(
				eq(agent_messages.profile_id, item.profileId),
				about(agent_message_proposals.capability, names)
			)
		);

	const presentOf = (capability: string, id: number) =>
		names.get(split(capability)[1])?.get(Number(id));

	// What these items were called before, for the records that name one as the
	// parent of something else.
	const present = presentOf(`edit_${item.entity}`, item.id)!.label;
	const renamed = new Map(oldTexts.map((text) => [text, present]));
	for (const { capability, target } of edits) {
		const now = presentOf(capability, target.id)?.label;
		if (now && split(capability)[0] !== 'reorder') renamed.set(target.label, now);
	}
	const parentName = (value: unknown) =>
		typeof value === 'string' ? (renamed.get(value) ?? value) : value;

	const relabel = <T extends Target>(capability: string, target: T): T => {
		const now = presentOf(capability, target.id);
		return now ? { ...target, label: now.label } : target;
	};

	const values = (capability: string, held: Values): Values => {
		const [verb, section] = split(capability);
		const next = { ...held };
		const { owner } = PROFILE_RESOURCES[section];
		if (owner.via === 'parent') {
			for (const key of [owner.nameField, `${section}.${owner.nameField}`]) {
				if (key in next) next[key] = parentName(next[key]);
			}
		}
		if (verb !== 'reorder') return next;
		// A reorder keeps what its entries and their groups were called.
		if (next.names) {
			next.names = Object.fromEntries(
				Object.entries(next.names as Values).map(([id, name]) => [
					id,
					presentOf(capability, Number(id))?.name ?? name
				])
			);
		}
		if (Array.isArray(next.groups)) {
			next.groups = next.groups.map((group) => ({ ...group, name: parentName(group.name) }));
		}
		return next;
	};

	/** The columns to write, or null when nothing in the record changes. */
	const changed = <T extends object>(before: T, after: Partial<T>): Partial<T> | null => {
		const keys = (Object.keys(after) as (keyof T)[]).filter(
			(key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])
		);
		return keys.length > 0
			? (Object.fromEntries(keys.map((key) => [key, after[key]])) as Partial<T>)
			: null;
	};

	// A reorder is about the profile, and so is a request or a proposal to add:
	// their target's id is no row of the section.
	const namesRow = (capability: string, verbs: string[]) => !verbs.includes(split(capability)[0]);

	for (const row of edits) {
		const set = changed(row, {
			...(namesRow(row.capability, ['reorder']) && {
				target: relabel(row.capability, row.target)
			}),
			fields: values(row.capability, row.fields),
			previous: values(row.capability, row.previous)
		});
		if (set) await tx.update(capability_edits).set(set).where(eq(capability_edits.id, row.id));
	}
	for (const row of requests) {
		const set = changed(row, {
			...(namesRow(row.capability, ['reorder', 'add']) && {
				target: relabel(row.capability, row.target)
			}),
			// One still waiting is not history yet; see `clearFieldHistory`.
			...(row.status !== 'pending' && {
				fields: values(row.capability, row.fields),
				previous: values(row.capability, row.previous)
			})
		});
		if (set) {
			await tx.update(capability_requests).set(set).where(eq(capability_requests.id, row.id));
		}
	}
	for (const { proposal: row } of proposals) {
		const set = changed(row, {
			...(namesRow(row.capability, ['reorder', 'add']) && {
				target: relabel(row.capability, row.target)
			}),
			...(row.created_row && { created_row: relabel(row.capability, row.created_row) }),
			...(row.applied_at && { fields: values(row.capability, row.fields) }),
			...(row.previous && { previous: values(row.capability, row.previous) })
		});
		if (set) {
			await tx
				.update(agent_message_proposals)
				.set(set)
				.where(eq(agent_message_proposals.id, row.id));
		}
	}
}
