/**
 * The older versions of one text field, read from the change log. A field in
 * another language is a field too (`summary.nl`), and so is an alternative
 * wording's text; see `overlay-history.ts`.
 *
 * Nothing is stored for this: `capability_edits` holds what every edit replaced,
 * whoever made it, and Recent Changes shows the same rows by change where this
 * shows them by field. So a mistake made on one device is there on another.
 *
 * Restoring is not here. The field saves the old text as if it were typed, and
 * that save is logged like any other. `keepBeforeRestore` first makes a version
 * of the text it replaces.
 */
import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	agent_message_proposals,
	agent_messages,
	capability_edits,
	capability_requests,
	profile_field_variants,
	profiles
} from '#lib/server/db/schema.ts';
import { FIELD_VARIANT_VALUE } from '#lib/field-variants.ts';
import { BASIC_INFO_COLUMNS, PROFILE_ROW } from './basic-info';
import { lockChangeLog, recordRestore, type EditSource } from './change-log';
import { replacedMost, withinSession } from './edit-session';
import { presentNames, renameInHistory } from './history-names';
import {
	currentTranslations,
	currentWording,
	overlayEdits,
	ownedWording,
	translatedFields,
	WORDING,
	type HistoryEntity,
	type HistoryItem
} from './overlay-history';
import { EDIT_BASIC_INFO, PROFILE_DETAIL_COLUMNS, profileRowEdits } from './profile-row-history';
import { PROFILE_RESOURCES, type SectionRow } from './resources';
import { actorForRow, readOwnedRow } from './write';

export type { HistoryEntity, HistoryItem };

export interface FieldVersion {
	value: string;
	/** When it was replaced, and by whom. */
	replacedAt: Date;
	replacedBy: EditSource;
}

type LoggedRow = Pick<
	typeof capability_edits.$inferSelect,
	| 'id'
	| 'source'
	| 'target'
	| 'fields'
	| 'previous'
	| 'reverted_at'
	| 'date_created'
	| 'date_updated'
>;

export const FIELD_HISTORY_DAYS = 90;
/** Kept whatever their age, so a mistake noticed late can still be put right. */
export const VERSIONS_ALWAYS_KEPT = 10;

export function isHistoryEntity(value: string): value is HistoryEntity {
	return value === PROFILE_ROW || value === WORDING || Object.hasOwn(PROFILE_RESOURCES, value);
}

/** The fields of an item that hold text. A date or a switch is set back by hand. */
export function historyFields(entity: HistoryEntity): string[] {
	return [...ownFields(entity), ...translatedFields(entity)];
}

function ownFields(entity: HistoryEntity): string[] {
	if (entity === PROFILE_ROW) return [...BASIC_INFO_COLUMNS, ...PROFILE_DETAIL_COLUMNS];
	if (entity === WORDING) return [FIELD_VARIANT_VALUE];
	return Object.entries(PROFILE_RESOURCES[entity].fields)
		.filter(([, spec]) => spec.kind === 'string' || spec.kind === 'url')
		.map(([column]) => column);
}

/** The item, or null when it does not exist or is not this user's. */
export async function ownedHistoryItem(
	entity: HistoryEntity,
	id: number,
	userId: string
): Promise<HistoryItem | null> {
	if (entity === WORDING) return ownedWording(id, userId);
	if (entity !== PROFILE_ROW) {
		const actor = await actorForRow(entity, id, userId);
		return actor ? { entity, id, profileId: actor.profileId } : null;
	}
	const own = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, id), eq(profiles.user_id, userId)),
		columns: { id: true }
	});
	return own ? { entity, id, profileId: id } : null;
}

function editActions(entity: HistoryEntity): string[] {
	return entity === PROFILE_ROW ? ['edit_profile', EDIT_BASIC_INFO] : [`edit_${entity}`];
}

function onItem(item: HistoryItem, actions: string[]) {
	return and(
		eq(capability_edits.profile_id, item.profileId),
		inArray(capability_edits.capability, actions),
		sql`${capability_edits.target}->>'id' = ${String(item.id)}`
	);
}

/**
 * The two names a row can hold a field under: `write.ts` records the column, an
 * agent's change the name on the wire (`side_project.summary`).
 */
function spellings(entity: HistoryEntity, field: string): [string, string] {
	return [field, `${entity}.${field}`];
}

/** What a record holds for a field, or undefined when it does not mention it. */
function valueOf(
	values: Record<string, unknown>,
	entity: HistoryEntity,
	field: string
): unknown | undefined {
	const key = spellings(entity, field).find((name) => Object.hasOwn(values, name));
	return key === undefined ? undefined : values[key];
}

/**
 * The rows that begin a session of this field, oldest first.
 *
 * Only these hold a version: what the later ones of a session replaced is a
 * half-typed text. `rows` is oldest first.
 */
function sessionStarts<T extends LoggedRow>(rows: T[], entity: HistoryEntity, field: string): T[] {
	const starts: T[] = [];
	let session: { startedAt: Date; lastAt: Date } | null = null;

	for (const row of rows) {
		const before = valueOf(row.previous, entity, field);
		if (before === undefined) continue;

		const own = row.source === 'ui' && !row.reverted_at;
		const joins =
			own &&
			!row.target.restored &&
			session !== null &&
			withinSession(session, row.date_created) &&
			!replacedMost(before, valueOf(row.fields, entity, field));
		const lastAt = row.date_updated ?? row.date_created;

		if (joins && session) {
			session.lastAt = lastAt;
			continue;
		}
		starts.push(row);
		session = own ? { startedAt: row.date_created, lastAt } : null;
	}
	return starts;
}

/**
 * A field's older versions, newest first, without the text it holds now.
 * `rows` is every edit of the item, oldest first.
 */
export function versionsOf(
	rows: LoggedRow[],
	entity: HistoryEntity,
	field: string,
	current: unknown
): FieldVersion[] {
	const versions = sessionStarts(rows, entity, field).map((row) => ({
		value: valueOf(row.previous, entity, field),
		replacedAt: row.date_created,
		replacedBy: row.source as EditSource
	}));

	// Undoing a change from Recent Changes writes no row of its own, so the text
	// it took away is only in the change that was undone.
	for (const row of rows) {
		if (!row.reverted_at) continue;
		versions.push({
			value: valueOf(row.fields, entity, field),
			replacedAt: row.reverted_at,
			replacedBy: 'ui'
		});
	}

	const seen = new Set<unknown>([current]);
	return versions
		.sort((a, b) => b.replacedAt.getTime() - a.replacedAt.getTime())
		.filter((version): version is FieldVersion => {
			if (typeof version.value !== 'string' || version.value.trim() === '') return false;
			if (seen.has(version.value)) return false;
			seen.add(version.value);
			return true;
		});
}

async function readItem(item: HistoryItem): Promise<{
	rows: LoggedRow[];
	current: Record<string, unknown>;
}> {
	const [rows, own, translations] = await Promise.all([
		db
			.select()
			.from(capability_edits)
			.where(onItem(item, editActions(item.entity)))
			.orderBy(asc(capability_edits.id)),
		item.entity === PROFILE_ROW
			? db.query.profiles.findFirst({ where: eq(profiles.id, item.id) })
			: item.entity === WORDING
				? currentWording(item)
				: readOwnedRow(item.entity, { profileId: item.profileId }, item.id),
		currentTranslations(item)
	]);
	return { rows, current: { ...(own as Record<string, unknown> | undefined), ...translations } };
}

/** Which fields of an item have an older version: where to show the button. */
export async function fieldsWithHistory(item: HistoryItem): Promise<string[]> {
	const { rows, current } = await readItem(item);
	return historyFields(item.entity).filter(
		(field) => versionsOf(rows, item.entity, field, current[field]).length > 0
	);
}

export async function readFieldHistory(item: HistoryItem, field: string): Promise<FieldVersion[]> {
	const { rows, current } = await readItem(item);
	return versionsOf(rows, item.entity, field, current[field]);
}

/**
 * Keep the text a field holds now, before `value` is put back in its place.
 * False when `value` is not one of the field's older versions.
 */
export async function keepBeforeRestore(
	item: HistoryItem,
	field: string,
	value: string
): Promise<boolean> {
	const { rows, current } = await readItem(item);
	if (current[field] === value) return true;
	const versions = versionsOf(rows, item.entity, field, current[field]);
	if (!versions.some((version) => version.value === value)) return false;

	const { profileId, entity, id } = item;
	if (entity === WORDING || translatedFields(entity).includes(field)) {
		const before = (current[field] as string | undefined) ?? null;
		for (const edit of await overlayEdits(item, [{ field, before, after: value }])) {
			await recordRestore(edit);
		}
		return true;
	}
	if (entity === PROFILE_ROW) {
		for (const edit of profileRowEdits(profileId, { [field]: value }, current)) {
			await recordRestore(edit);
		}
		return true;
	}
	await recordRestore({
		profileId,
		source: 'ui',
		action: `edit_${entity}`,
		target: { id, label: PROFILE_RESOURCES[entity].rowLabel(current as SectionRow) },
		fields: { [field]: value },
		previous: { [field]: current[field] ?? null }
	});
	return true;
}

/**
 * Remove a field's old texts for good, whoever replaced them.
 *
 * From the log, and from the requests and proposals about the item, which hold
 * the same text: a change, or a delete that was turned down. A change of the
 * applicant's own that held nothing else goes; an agent's stays as a record that
 * it happened, without its text and without an undo. Where the text was part of
 * the item's name, the records get the present name (`history-names.ts`).
 *
 * A request still waiting for an answer keeps its texts: it is not history yet.
 * A proposal in the chat has no "declined", so one nobody applied loses the old
 * text and keeps the new one. It can still be applied, since that reads the
 * field again.
 */
export async function clearFieldHistory(item: HistoryItem, field: string): Promise<void> {
	const [column, wire] = spellings(item.entity, field);
	const without = (values: PgColumn) => sql`${values} - ${column}::text - ${wire}::text`;

	const edits = editActions(item.entity);
	// An add is where a row's first text is.
	const actions = item.entity === PROFILE_ROW ? edits : [...edits, `add_${item.entity}`];
	// Asked, and not done: the item is still there.
	const asked = [...edits, `delete_${item.entity}`];
	const targetId = String(item.id);
	const names = await presentNames(item, field);

	await db.transaction(async (tx) => {
		await lockChangeLog(tx, item.profileId);

		const before = await tx
			.select({
				id: capability_edits.id,
				proposal: capability_edits.proposal_id,
				fields: capability_edits.fields,
				previous: capability_edits.previous
			})
			.from(capability_edits)
			.where(onItem(item, actions));
		if (names) {
			const oldTexts = before
				.flatMap((row) => [row.fields, row.previous])
				.map((values) => valueOf(values, item.entity, field))
				.filter((value) => typeof value === 'string' && value !== '');
			await renameInHistory(tx, item, names, oldTexts as string[]);
		}

		await tx
			.update(capability_edits)
			.set({
				fields: without(capability_edits.fields),
				previous: without(capability_edits.previous)
			})
			.where(onItem(item, actions));

		await tx
			.delete(capability_edits)
			.where(
				and(
					onItem(item, edits),
					eq(capability_edits.source, 'ui'),
					sql`${capability_edits.fields} = '{}'::jsonb`,
					sql`${capability_edits.previous} = '{}'::jsonb`
				)
			);

		await tx
			.update(capability_requests)
			.set({
				fields: without(capability_requests.fields),
				previous: without(capability_requests.previous)
			})
			.where(
				and(
					eq(capability_requests.profile_id, item.profileId),
					ne(capability_requests.status, 'pending'),
					or(
						inArray(
							capability_requests.edit_id,
							before.map((row) => row.id)
						),
						and(
							inArray(capability_requests.capability, asked),
							sql`${capability_requests.target}->>'id' = ${targetId}`
						)
					)
				)
			);

		const applied = before.map((row) => row.proposal).filter((id) => id !== null);
		await tx
			.update(agent_message_proposals)
			.set({
				fields: without(agent_message_proposals.fields),
				previous: without(agent_message_proposals.previous)
			})
			.where(
				and(
					inArray(agent_message_proposals.id, applied),
					isNotNull(agent_message_proposals.applied_at)
				)
			);

		await tx
			.update(agent_message_proposals)
			.set({ previous: without(agent_message_proposals.previous) })
			.where(
				and(
					inArray(agent_message_proposals.capability, asked),
					sql`${agent_message_proposals.target}->>'id' = ${targetId}`,
					isNull(agent_message_proposals.applied_at),
					inArray(
						agent_message_proposals.message_id,
						tx
							.select({ id: agent_messages.id })
							.from(agent_messages)
							.where(eq(agent_messages.profile_id, item.profileId))
					)
				)
			);
	});
}

export type PrunableRow = LoggedRow & Pick<typeof capability_edits.$inferSelect, 'capability'>;

/** The entity an edit belongs to, or null for an action that is not an edit of one. */
function editedEntity(action: string): HistoryEntity | null {
	if (action === EDIT_BASIC_INFO) return PROFILE_ROW;
	if (!action.startsWith('edit_')) return null;
	const entity = action.slice('edit_'.length);
	return isHistoryEntity(entity) ? entity : null;
}

/** Whether a row is an edit that replaced a text. */
function replacedText(row: PrunableRow): boolean {
	const entity = editedEntity(row.capability);
	return (
		entity !== null &&
		historyFields(entity).some((field) => valueOf(row.previous, entity, field) !== undefined)
	);
}

/**
 * The rows of one profile that can go: the applicant's own edits of a text, past
 * the cutoff, and holding none of the newest versions of any field. `rows` is
 * oldest first.
 *
 * Every other change stays. The row of a deletion holds the only copy of what
 * was deleted.
 *
 * An edit of something deleted that long ago keeps nothing, since there is no
 * field left to restore it in. Agents' rows always stay: approvals and answers
 * link to them, and there are few.
 *
 * Deleting a wording is not in the log, so `wordings` says which there still are.
 */
export function prunableEdits(
	rows: PrunableRow[],
	cutoff: Date,
	wordings: ReadonlySet<number> = new Set()
): number[] {
	const kept = new Set<number>();
	const deleted = new Set<string>();
	const items = new Map<string, { entity: HistoryEntity; rows: PrunableRow[] }>();

	for (const row of rows) {
		if (row.capability.startsWith('delete_') && row.date_created < cutoff) {
			deleted.add(`${row.capability.slice('delete_'.length)}:${row.target.id}`);
		}
		const entity = editedEntity(row.capability);
		if (!entity) continue;
		const key = `${entity}:${row.target.id}`;
		const item = items.get(key) ?? { entity, rows: [] };
		item.rows.push(row);
		items.set(key, item);
	}

	for (const [key, item] of items) {
		if (deleted.has(key)) continue;
		if (item.entity === WORDING && !wordings.has(item.rows[0].target.id)) continue;
		for (const field of historyFields(item.entity)) {
			for (const row of sessionStarts(item.rows, item.entity, field).slice(-VERSIONS_ALWAYS_KEPT)) {
				kept.add(row.id);
			}
		}
	}

	return rows
		.filter(
			(row) =>
				row.source === 'ui' &&
				(row.date_updated ?? row.date_created) < cutoff &&
				!kept.has(row.id) &&
				replacedText(row)
		)
		.map((row) => row.id);
}

/** Apply `prunableEdits` to every profile that has rows old enough. Not reversible. */
export async function pruneFieldHistory(days = FIELD_HISTORY_DAYS): Promise<number> {
	const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
	const due = await db
		.selectDistinct({ id: capability_edits.profile_id })
		.from(capability_edits)
		.where(and(eq(capability_edits.source, 'ui'), lt(capability_edits.date_created, cutoff)));

	let deleted = 0;
	for (const { id } of due) {
		const rows = await db
			.select()
			.from(capability_edits)
			.where(eq(capability_edits.profile_id, id))
			.orderBy(asc(capability_edits.id));
		const wordings = await db
			.select({ id: profile_field_variants.id })
			.from(profile_field_variants)
			.where(eq(profile_field_variants.profile_id, id));
		const ids = prunableEdits(rows, cutoff, new Set(wordings.map((wording) => wording.id)));
		for (let at = 0; at < ids.length; at += 1000) {
			const batch = ids.slice(at, at + 1000);
			await db.delete(capability_edits).where(inArray(capability_edits.id, batch));
			deleted += batch.length;
		}
	}
	return deleted;
}
