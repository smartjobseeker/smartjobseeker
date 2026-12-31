/**
 * What the change log calls an item, after its history is cleared.
 *
 * A record names the item by its own text: a role by its position and employer,
 * a highlight by its first line. What is filed under an item carries that name
 * too ("Go — Harbour master at Acme Corp"). So a text cleared from the log would
 * still be read there as a name, and the records take the present name instead.
 *
 * What was deleted stays on record by its own name, with the present name of what
 * it was in.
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

/**
 * The present names of one item and of everything under it, by section and id.
 * Null for a row of such a section that is under something else.
 */
export type PresentNames = Map<
	ProfileResourceName,
	Map<number, { label: string; name: string } | null>
>;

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
	const add = async (
		name: ProfileResourceName,
		all: SectionRow[],
		isUnder: (row: SectionRow) => boolean = () => true
	) => {
		const { rowLabel, shortLabel } = PROFILE_RESOURCES[name];
		names.set(
			name,
			new Map(
				all.map((r) => [
					Number(r.id),
					isUnder(r) ? { label: rowLabel(r), name: (shortLabel ?? rowLabel)(r) } : null
				])
			)
		);
		const ids = new Set(all.filter(isUnder).map((r) => Number(r.id)));
		for (const child of PROFILE_RESOURCE_NAMES) {
			const { owner } = PROFILE_RESOURCES[child];
			if (owner.via !== 'parent' || owner.parent !== name) continue;
			await add(child, await readOwnedRows(child, actor), (r) => ids.has(Number(r[owner.key])));
		}
	};
	await add(section, [row]);
	return names;
}

/** What a verb does to a picture, the logo or a link of an entry, after the entry's section. */
const ON_ENTRY = '_(screenshots?|logo|related_link)$';

/**
 * The verb and the section of a record. `onEntry`: it is about something the
 * entry has, and its target is that entry whatever the verb.
 */
function split(capability: string) {
	const at = capability.indexOf('_');
	const rest = capability.slice(at + 1);
	const section = rest.replace(new RegExp(ON_ENTRY), '');
	return {
		verb: capability.slice(0, at),
		section: section as ProfileResourceName,
		onEntry: section !== rest
	};
}

/** An edit or a delete of a related link, whose target is the link itself. */
const isLink = (capability: string) =>
	capability.endsWith('_related_link') && !split(capability).onEntry;

/** The records about these sections, whatever was done to them, and about links. */
function about(column: PgColumn, names: PresentNames): SQL {
	const sections = sql.join(
		[...names.keys(), 'related_link'].map((name) => sql`${name}`),
		sql`, `
	);
	const rest = sql`substring(${column} from position('_' in ${column}) + 1)`;
	return sql`regexp_replace(${rest}, ${ON_ENTRY}, '') in (${sections})`;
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
		names.get(split(capability).section)?.get(Number(id));

	// A reorder is about the profile, and so is a request or a proposal to add:
	// their target's id is no row of the section.
	const namesRow = (capability: string, verbs: string[]) => {
		const { verb, onEntry } = split(capability);
		return onEntry || !verbs.includes(verb);
	};

	// What these items were called before, for the records that name one as the
	// parent of something else.
	const present = presentOf(`edit_${item.entity}`, item.id)!.label;
	const renamed = new Map(oldTexts.map((text) => [text, present]));
	for (const { capability, target } of edits) {
		const now = presentOf(capability, target.id)?.label;
		if (now && namesRow(capability, ['reorder'])) renamed.set(target.label, now);
	}
	const parentName = (value: unknown) =>
		typeof value === 'string' ? (renamed.get(value) ?? value) : value;

	const relabel = <T extends Target>(capability: string, target: T): T => {
		const now = presentOf(capability, target.id);
		if (now) return { ...target, label: now.label };
		const { section } = split(capability);
		// Not there any more: its own name stays, and what it was in is renamed.
		const gone = names.has(section) && now === undefined;
		if (!gone || PROFILE_RESOURCES[section].owner.via !== 'parent') return target;
		const old = [...renamed.keys()].find((name) => target.label.endsWith(` — ${name}`));
		if (!old) return target;
		return { ...target, label: target.label.slice(0, -old.length) + renamed.get(old) };
	};

	const values = (capability: string, held: Values): Values => {
		const { verb, section, onEntry } = split(capability);
		if (isLink(capability))
			return 'entry' in held ? { ...held, entry: parentName(held.entry) } : held;
		if (onEntry) return held;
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
