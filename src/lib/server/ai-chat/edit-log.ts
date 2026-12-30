/**
 * What has changed a profile, and how to put it back.
 *
 * HTTP-free, like `executeCapability` and for the same reason: the page that
 * shows the feed is the only caller today and should not also be the only place
 * the rules are written down. An MCP server exposing "what have you changed?"
 * and "undo that" calls these.
 *
 * ## It used to be only the assistant's history
 *
 * And it said so: a `ui` source would have been "a claim nobody makes", because
 * form actions write through `profile/write.ts` and never reach the registry.
 * They still don't — `write.ts` records for itself now (see `change-log.ts`),
 * which is what turns this from an account of what the assistant did into an
 * account of what happened. The two land as the same action name where they are
 * the same write: an edit is `edit_work_experience` whether a person or a
 * proposal made it, and undoes identically either way.
 *
 * Deleting used to be the one thing only a person could do, resolved here
 * through a list of its own so that no agent would be offered it. Since
 * 2026-11-10 an agent over MCP may ask for a delete that the applicant confirms
 * (`delete-capabilities.ts`), so a person's delete and an approved one both land
 * as `delete_<section>` and read alike, as an edit does. Showing something
 * hidden and reordering a section took the same route earlier, as `show_*` and
 * `reorder_*`.
 *
 * ## Recording is not optional, and it is not the caller's job
 *
 * `recordChange` is called from inside `executeCapability` and from inside each
 * of `write.ts`'s writes, after the write. Every surface therefore logs by
 * construction rather than by remembering to — which is the property the whole
 * table exists for, since the surface that most needs logging is the one nobody
 * is watching.
 *
 * It is also why a failure to log does not fail the write. The change already
 * happened; throwing there would report failure for something that succeeded,
 * and the caller would reasonably retry it. A missing log row is bad, and a
 * double-applied edit is worse.
 *
 * ## What undo means here
 *
 * `revertEdit` writes the before-image back through the capability's own
 * `revert`, which goes through the same ownership check as the original write —
 * a log row is a record, not a licence. Rights are re-asked because they are
 * lost inside the window this feed spans, not only outside it.
 *
 * It restores the recorded state, so it overwrites anything that happened
 * since. That is what undo is, and it is why the feed shows the timestamp and
 * the before-image next to the button rather than only a verb.
 *
 * ## Undo is per change, and the order is not free
 *
 * There is no version history here — one before-image per change, per field —
 * so "roll back to Tuesday" is a sequence of undos rather than one operation.
 * That works, in one direction only. Take a field written twice:
 *
 *     v0 --A--> v1 --B--> v2       A recorded v0, B recorded v1
 *
 * Undoing B then A lands on v0, which is what was asked for. Undoing A first
 * writes v0 over v2 — discarding B's change while B still reads as applied —
 * and then undoing B writes v1, leaving a value nobody ever chose. Nothing
 * about the record is wrong; it is simply that a before-image is only the
 * inverse of its own write when nothing has happened on top of it.
 *
 * So an undo is refused while a NEWER un-reverted change touched the same
 * fields of the same row, and the refusal names the one to undo first. The feed
 * lists newest-first, so working down it was always the right order — this is
 * what stops the wrong one being a silent mongrel instead of a message.
 *
 * Not every action has one. `add_*` deliberately does not: the row is on its own
 * page with a delete control, and giving the registry a delete is the one thing
 * the hide-not-delete design refused. Nor does `delete_*`, for a harder reason —
 * a project owns its technologies and documents by cascade, so a re-create would
 * restore the text and none of the things that hung off it. The feed says where
 * to go instead, the same way the manifest names a page it cannot reach.
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, desc, eq, gt, inArray, isNull, notInArray } from 'drizzle-orm';
import { agent_message_proposals, capability_edits } from '#lib/server/db/schema.ts';
import { recordChange, type EditSource } from '#lib/server/profile/change-log.ts';
import {
	EDIT_BASIC_INFO,
	isDetailColumn,
	PROFILE_DETAIL_COLUMNS,
	revertBasicInfo
} from '#lib/server/profile/profile-row-history.ts';
import {
	EDIT_WORDING,
	revertWording,
	translatedFields,
	WORDING
} from '#lib/server/profile/overlay-history.ts';
import { scoreProposalTurn } from '#lib/server/monitoring/product-scores.ts';
import { deletedWithChange } from './delete-capabilities';
import { isTextCapability, kindForTextCapability } from './text-version-capabilities';
import { isTextCommitCapability, kindForTextCommitCapability } from './text-commit-capabilities';
import { PROFILE_RESOURCES, type ProfileResourceName } from '#lib/server/profile/resources.ts';
import { translatableColumns } from '#lib/server/profile/section-translations.ts';
import { FIELD_VARIANT_VALUE } from '#lib/field-variants.ts';
import { TRANSLATION_LOCALES } from '#lib/resume-translations.ts';
import {
	CAPABILITIES,
	describeFieldChanges,
	describeProposalChanges,
	type Capability,
	type CapabilityActor,
	type ProposedChange
} from './capabilities';

export type { EditSource };

/** Anything the history can hold: every write is a capability, a person's delete included. */
export type LoggedAction = Capability;

export interface EditLogEntry {
	id: number;
	capability: LoggedAction;
	source: EditSource;
	/** Whole, `path` included: the feed links to the row's own page where it has one. */
	target: { id: number; label: string; match?: string; path?: string; report?: string };
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
	revertedAt: Date | null;
	createdAt: Date;
	/** What the capability calls itself, for a feed that shouldn't print `edit_work_experience`. */
	title: string;
	/** Whether this one can be put back — see the note above on why some cannot. */
	revertible: boolean;
	/**
	 * The newer change that has to be undone first, if there is one.
	 *
	 * Null for most entries, and null for everything that could not be undone
	 * anyway. Set means the undo would not restore what its before-image says —
	 * see the ordering note above.
	 */
	supersededBy: number | null;
	/**
	 * Written by the assistant without anyone clicking Apply, because the
	 * applicant said it had happened (ai-chat/direct-log.ts). The feed says so:
	 * "by the assistant" alone would read as a card they accepted.
	 */
	direct: boolean;
}

/** What the ordering rule needs of a change. Both a log row and an entry fit. */
interface LoggedChange {
	id: number;
	capability: string;
	target: { id: number; label?: string };
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
}

/**
 * Every field name one change is about.
 *
 * The union of what it wrote and what it recorded to put back, because those
 * are not always the same set: `hide_*` writes no fields and records `tags`,
 * and it is the recorded half that a later change would invalidate.
 */
function touchedFields(change: LoggedChange): string[] {
	return [
		...new Set([
			...Object.keys(change.fields ?? {}),
			...Object.keys(change.previous ?? {}),
			// Approving a new version and using an older one both replace the text, under
			// a field name of their own.
			...(textScope(change.capability) ? ['text'] : [])
		])
	];
}

/** The two verbs that change what a text of one kind says, as one scope. */
function textScope(action: string): string | null {
	const kind = isTextCapability(action)
		? kindForTextCapability(action)
		: isTextCommitCapability(action)
			? kindForTextCommitCapability(action)
			: null;
	return kind && `text ${kind}`;
}

/** Whether a change has something an undo puts back; see `CapabilityDef.canRevert`. */
function canBeReverted(action: string, previous: Record<string, unknown>): boolean {
	// An edit whose old text was cleared (`clearFieldHistory`) has nothing left.
	if (action.startsWith('edit_') && Object.keys(previous ?? {}).length === 0) return false;
	if (action === EDIT_BASIC_INFO || action === EDIT_WORDING) return true;
	const def = action in CAPABILITIES ? CAPABILITIES[action as Capability] : null;
	return !!def?.revert && (def.canRevert?.(previous) ?? true);
}

/**
 * Whether a later change can stand in the way of an undo. A version that only
 * joined a timeline cannot: it changed nothing, and there is no undo of it to do
 * first. Any other verb without an undo still does, since it did change the row.
 */
function changedSomething(change: LoggedChange): boolean {
	const def =
		change.capability in CAPABILITIES ? CAPABILITIES[change.capability as Capability] : null;
	return def?.canRevert?.(change.previous ?? {}) ?? true;
}

/**
 * What "the same row" means for the ordering rule.
 *
 * A section, so that hiding, showing and editing one work experience all land
 * on one key — three actions, one row, and a later hide really does sit on top
 * of an earlier edit's tags. A capability that acts on something other than a
 * section keys on its own name instead, which is exact rather than approximate:
 * the three job verbs write disjoint columns, so two of them can never both be
 * about the same field of the same job.
 */
function rowScope(action: string): string {
	return sectionOf(action)?.[1] ?? textScope(action) ?? action;
}

/**
 * The newest un-reverted change standing in front of this one's undo.
 *
 * `newer` must hold only changes made after this one and not themselves undone;
 * newest first, so the one returned is where the applicant has to start.
 * Exported for the feed, which computes it over the window it has already
 * loaded rather than asking again per row.
 */
export function supersedingChange<T extends LoggedChange>(
	change: LoggedChange,
	newer: T[]
): T | null {
	const fields = new Set(touchedFields(change));
	const scope = rowScope(change.capability);

	return (
		newer.find(
			(later) =>
				changedSomething(later) &&
				rowScope(later.capability) === scope &&
				later.target?.id === change.target?.id &&
				touchedFields(later).some((field) => fields.has(field))
		) ?? null
	);
}

/** Every action that could be about the same row as this one — the SQL filter. */
function siblingActions(action: string): string[] {
	const scope = rowScope(action);
	const all = Object.keys(CAPABILITIES);
	const siblings = all.filter((name) => rowScope(name) === scope);
	// An action the registry no longer has still has to match itself, or its own
	// history would stop blocking anything.
	return siblings.includes(action) ? siblings : [...siblings, action];
}

/** Newest first. */
const DEFAULT_LIMIT = 50;

/**
 * Record a capability's write.
 *
 * The row is built in `change-log.ts`, which knows nothing about capabilities —
 * `write.ts` records through it too, and importing this module from there would
 * close a circle through the registry. This is the capability-shaped door onto
 * it, kept so `executeCapability` reads as it always did.
 */
export async function recordEdit(opts: {
	profileId: number;
	source: EditSource;
	capability: Capability;
	target: { id: number; label: string };
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
}): Promise<number> {
	return recordChange({ ...opts, action: opts.capability });
}

/**
 * What an entry means: its title, and the undo if it has one.
 *
 * Null for an action the registry does not have: a capability can be removed
 * from it while its history stays (`hide_language` was one for a day), and the
 * row still describes what happened; it just cannot be named or undone.
 */
function definitionFor(action: string): { title: string; revert?: unknown } | null {
	// The edits only a person makes, so they have no capability to be named by.
	if (action === EDIT_BASIC_INFO) return { title: 'Change your name, contact or business details' };
	if (action === EDIT_WORDING) return { title: 'Edit an alternative wording' };
	return action in CAPABILITIES ? CAPABILITIES[action as Capability] : null;
}

function toEntry(row: typeof capability_edits.$inferSelect): EditLogEntry {
	const action = row.capability as LoggedAction;
	const def = definitionFor(action);

	return {
		id: row.id,
		capability: action,
		source: row.source as EditSource,
		target: row.target,
		fields: row.fields,
		previous: row.previous,
		revertedAt: row.reverted_at,
		createdAt: row.date_created,
		title: def?.title ?? action,
		revertible: canBeReverted(action, row.previous) && !row.reverted_at,
		// Filled by readEditLog, which is the caller that has the newer entries to
		// compare against. A row on its own cannot answer this.
		supersededBy: null,
		// Filled by readEditLog too: it is the proposal's to say, not the log row's.
		direct: false
	};
}

/**
 * One entry's field-level diff, whichever registry wrote it.
 *
 * ## The two sources spell their fields differently
 *
 * A capability records what the model proposed, and the model is given
 * namespaced names — `work_experience_project.outcome` — because one proposal
 * schema carries every live capability's fields and several sections have a
 * `summary`. `write.ts` records columns, because that is what it wrote. Same
 * action, same undo, two key shapes, and describing one with the other's field
 * list matches nothing: the first UI edits landed in the history with no diff
 * at all beside a title that said something had changed.
 *
 * So a section's entry is described against the section's own columns, with the
 * prefix taken off whichever keys have one. One rendering for one kind of
 * change, whoever made it.
 *
 * ## And four that describe themselves better without one
 *
 * A **reorder** has nothing to say field by field. One an agent asked for kept
 * the names of what it moved, so it shows the same list its approval card did;
 * one made by dragging on the page kept only row ids, and a list of those would
 * be true and unreadable, so its title and undo stand alone. **Hiding** and
 * **showing** write only the tag pair that does it, which is the mechanism
 * rather than the change — "Hide this work experience" is the whole of what
 * happened. A **tag change** is the same mechanism with a sentence of its own,
 * "Where it prints: Everywhere → Not on the resume", which is what its card
 * said; the column diff would print "!resume". A **deletion** is the opposite:
 * the row's columns on the left and nothing on the right, which is the whole
 * of "where did that go".
 */
export function describeLoggedChange(entry: EditLogEntry): ProposedChange[] {
	const section = sectionOf(entry.capability);

	if ((entry.capability as string) === EDIT_BASIC_INFO) {
		return describeFieldChanges(
			[
				...PROFILE_DETAIL_COLUMNS,
				...translatedFields('profile').filter((field) => isDetailColumn(field.split('.')[0]))
			],
			entry.fields,
			entry.previous
		);
	}
	if ((entry.capability as string) === EDIT_WORDING) {
		return describeFieldChanges(
			[FIELD_VARIANT_VALUE, ...translatedFields(WORDING)],
			entry.fields,
			entry.previous
		).map((change) => ({ ...change, label: change.label.replace('Value', 'Text') }));
	}

	// A job or an application capability: not a section, so its own field list is
	// the only one there is.
	if (!section) {
		return entry.capability in CAPABILITIES
			? describeProposalChanges(entry.capability as Capability, entry.fields, entry.previous)
			: [];
	}

	const [verb, resource] = section;
	if (verb === 'reorder') {
		return entry.previous.names
			? describeProposalChanges(entry.capability as Capability, entry.fields, entry.previous)
			: [];
	}
	if (verb === 'hide' || verb === 'show') return [];
	if (verb === 'tag') {
		return describeProposalChanges(entry.capability as Capability, entry.fields, entry.previous);
	}

	// Each column's translations right after it, by the same prefix-less name
	// `byColumn` gives them (`text.nl`), so a change that rewrote the English and
	// the Dutch reads as the pair it was.
	const translatable = translatableColumns(resource);
	const changes = describeFieldChanges(
		Object.keys(PROFILE_RESOURCES[resource].fields).flatMap((column) =>
			translatable.includes(column)
				? [column, ...TRANSLATION_LOCALES.map((locale) => `${column}.${locale}`)]
				: [column]
		),
		byColumn(entry.fields),
		byColumn(entry.previous)
	);

	// What the cascade took along, where the delete was a request that recorded
	// it. An editor's delete records only the row, and adds nothing here.
	return verb === 'delete' ? [...changes, ...deletedWithChange(entry.previous)] : changes;
}

/** The verb and section of a profile action, or null for anything else. */
function sectionOf(action: string): [string, ProfileResourceName] | null {
	const at = action.indexOf('_');
	if (at === -1) return null;
	const resource = action.slice(at + 1);
	return resource in PROFILE_RESOURCES
		? [action.slice(0, at), resource as ProfileResourceName]
		: null;
}

/** `work_experience_project.outcome` -> `outcome`, and a column left alone. */
function byColumn(values: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(values).map(([key, value]) => [key.slice(key.indexOf('.') + 1), value])
	);
}

export async function readEditLog(
	profileId: number,
	limit = DEFAULT_LIMIT,
	/** Without the edits only a person makes, for a reader that may not see old details. */
	{ forAgent = false }: { forAgent?: boolean } = {}
): Promise<EditLogEntry[]> {
	const rows = await db
		.select()
		.from(capability_edits)
		.where(
			and(
				eq(capability_edits.profile_id, profileId),
				forAgent
					? notInArray(capability_edits.capability, [EDIT_BASIC_INFO, EDIT_WORDING])
					: undefined
			)
		)
		.orderBy(desc(capability_edits.date_created), desc(capability_edits.id))
		.limit(limit);

	// Which of them the assistant wrote without a click. A second, small query
	// rather than a join, so the rows keep the one shape `toEntry` reads.
	const proposalIds = rows
		.map((row) => row.proposal_id)
		.filter((id): id is number => typeof id === 'number');
	const direct = new Set(
		proposalIds.length > 0
			? (
					await db
						.select({ id: agent_message_proposals.id })
						.from(agent_message_proposals)
						.where(
							and(
								inArray(agent_message_proposals.id, proposalIds),
								eq(agent_message_proposals.disposition, 'direct')
							)
						)
				).map((row) => row.id)
			: []
	);

	const entries = rows.map((row) => ({
		...toEntry(row),
		direct: typeof row.proposal_id === 'number' && direct.has(row.proposal_id)
	}));

	// Newest first, so everything that could block entry `i` is already in
	// `entries[0..i-1]` — whatever the window's size. Computed here rather than
	// per row in SQL: the comparison is against the newer entries, and this is
	// the only place that has them all at once.
	return entries.map((entry, i) => ({
		...entry,
		supersededBy: entry.revertible
			? (supersedingChange(
					entry,
					entries.slice(0, i).filter((later) => !later.revertedAt)
				)?.id ?? null)
			: null
	}));
}

export type RevertRefusal =
	| 'not_found'
	| 'already_reverted'
	| 'not_revertible'
	/** A newer un-reverted change is sitting on top of this one — see the ordering note. */
	| 'superseded'
	| 'failed';

export type RevertOutcome = { ok: true } | { ok: false; reason: RevertRefusal; error: string };

/**
 * Put one logged change back.
 *
 * Scoped by profile in the same query that finds the row, so an id belonging to
 * someone else is indistinguishable from one that does not exist — the caller
 * learns nothing either way.
 */
export async function revertEdit(editId: number, actor: CapabilityActor): Promise<RevertOutcome> {
	const [row] = await db
		.select()
		.from(capability_edits)
		.where(and(eq(capability_edits.id, editId), eq(capability_edits.profile_id, actor.profileId)))
		.limit(1);

	if (!row) {
		return { ok: false, reason: 'not_found', error: 'That change is not in your history.' };
	}
	if (row.reverted_at) {
		return { ok: false, reason: 'already_reverted', error: 'That change was already undone.' };
	}

	const action = row.capability as LoggedAction;
	const capability = action in CAPABILITIES ? CAPABILITIES[action as Capability] : null;
	const revert =
		row.capability === EDIT_BASIC_INFO
			? (_target: unknown, previous: Record<string, unknown>) =>
					revertBasicInfo(actor.profileId, previous)
			: row.capability === EDIT_WORDING
				? (target: { id: number }, previous: Record<string, unknown>) =>
						revertWording(actor.profileId, target.id, previous)
				: capability?.revert;

	if (!revert || !canBeReverted(action, row.previous)) {
		return {
			ok: false,
			reason: 'not_revertible',
			error: 'This kind of change cannot be undone from here.'
		};
	}

	// Anything later that is still standing and touched the same fields of the
	// same row. Narrowed in SQL to the actions that could possibly be about that
	// row, so this reads a handful and not a history — and asked here rather than
	// trusted from a page, which may have been open since before the later change
	// was made.
	const newer = await db
		.select()
		.from(capability_edits)
		.where(
			and(
				eq(capability_edits.profile_id, actor.profileId),
				isNull(capability_edits.reverted_at),
				gt(capability_edits.id, row.id),
				inArray(capability_edits.capability, siblingActions(action))
			)
		);
	const blocker = supersedingChange(
		row,
		[...newer].sort((a, b) => b.id - a.id)
	);
	if (blocker) {
		const title = definitionFor(blocker.capability)?.title ?? blocker.capability;
		return {
			ok: false,
			reason: 'superseded',
			error:
				`Undo "${title}" first — it changed the same thing afterwards, so putting ` +
				`this one back now would overwrite it with a value nobody chose.`
		};
	}

	// The capability's own authorize, against a fresh read — the same one the
	// write passed. A change made months ago is exactly the case where the row
	// has since been deleted or the profile switched.
	//
	// A UI action has none, and needs none: its target is a section rather than
	// a row it could read, and both of its reverts go through the write layer,
	// which scopes every statement to the actor's own profile. The check is the
	// write, one layer down, rather than a second one written here.
	//
	// `authorizeRevert` where the verb has one: an add's logged target is the row
	// it made rather than the owner it was addressed to, and the check that vets
	// an owner refuses a row. See CapabilityDef.authorizeRevert for why the two
	// are separate gates and not one widened check.
	const gate = capability?.authorizeRevert ?? capability?.authorize;
	if (capability && gate && !(await gate.call(capability, row.target, actor))) {
		return {
			ok: false,
			reason: 'not_found',
			error: 'You can no longer change what this edit changed.'
		};
	}

	try {
		await revert(row.target, row.previous, actor);
	} catch (e) {
		return {
			ok: false,
			reason: 'failed',
			error: e instanceof Error ? e.message : 'The change could not be undone.'
		};
	}

	// Conditional on still being un-reverted, so two clicks cannot both win and
	// write the before-image twice. The second finds nothing to update.
	const marked = await db
		.update(capability_edits)
		.set({ reverted_at: new Date() })
		.where(and(eq(capability_edits.id, editId), isNull(capability_edits.reverted_at)))
		.returning({ id: capability_edits.id });

	if (marked.length === 0) {
		return { ok: false, reason: 'already_reverted', error: 'That change was already undone.' };
	}

	// An undone proposal counts against the answer that made it.
	if (row.proposal_id) scoreProposalTurn(row.proposal_id, 'edit_undone', `edit:${editId}`, true);

	return { ok: true };
}
