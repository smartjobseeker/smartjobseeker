/**
 * The write side of the change log, and the only part of it a writer needs.
 *
 * ## Why this is not in `edit-log.ts`
 *
 * That file resolves a logged change back to the capability that made it, so it
 * imports the capability registry — which imports the generated profile
 * capabilities, which import `write.ts`. Recording from `write.ts` through it
 * would close that circle. Nothing here knows what a capability is: it is a row
 * describing something that happened, and the reading side is where the
 * meaning gets attached.
 *
 * ## What "logs by construction" means here
 *
 * The table used to hold what the assistant and MCP had changed, and said so:
 * a `ui` source would have been "a claim nobody makes", because form actions
 * went through `write.ts` and never reached the registry. They still don't. The
 * difference is that `write.ts` now records for itself, so a change made by a
 * person at a keyboard lands in the same history as one made by an agent —
 * which is what turns the page from an account of what the assistant did into
 * an account of what happened.
 *
 * Recording is per WRITE, not per door. There are three doors (the form-action
 * factory, `requireRowActor`, and the section endpoint's profile check) and
 * each sets `source` on the actor it resolves; a fourth would have to opt in,
 * which is the one part of this that is a convention rather than a guarantee.
 * What is guaranteed is the shape: every write that logs, logs the same way,
 * with a before-image taken inside the same call that overwrites it.
 *
 * ## And why a failed log does not fail the write
 *
 * Unchanged from when this lived next door, and worth restating where the
 * callers are. The change already happened. Throwing here would report failure
 * for something that succeeded and invite a retry, and a missing history row is
 * a great deal better than a doubly-applied edit.
 */

import { and, desc, eq, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { capability_edits } from '#lib/server/db/schema.ts';
import { replacedMost, standsApart, withinSession } from './edit-session';

/**
 * Which surface made a write.
 *
 * `ui` covers every door a person comes through — a form action, a REST patch
 * from an auto-saving editor — because what the history is asked is "did I do
 * this or did something else", and the answer does not get more useful by
 * naming which of their own forms it was.
 */
export type EditSource = 'chat' | 'mcp' | 'ui';

export interface RecordedChange {
	profileId: number;
	source: EditSource;
	/**
	 * What happened, as a capability name (`edit_work_experience`) or one of the
	 * UI-only actions beside them (`delete_…`, `reorder_…`, `show_…`). The
	 * reading side resolves it to a title and, where there is one, an undo.
	 */
	action: string;
	/** `restored` and `saved` are the two that never join a session: see `standsApart`. */
	target: { id: number; label: string; restored?: boolean; saved?: boolean };
	fields: Record<string, unknown>;
	previous: Record<string, unknown>;
}

/**
 * Returns the new row's id, which is the handle an undo is addressed by.
 *
 * It matters most where nobody is watching: an MCP tool result carries it back
 * so the agent can tell the applicant how to reverse what it just did, in the
 * transcript they are actually reading, rather than leaving them to find the
 * change in a feed they may not know exists.
 */
export async function recordChange(change: RecordedChange): Promise<number> {
	const [row] = await db
		.insert(capability_edits)
		.values({
			profile_id: change.profileId,
			source: change.source,
			capability: change.action,
			target: change.target,
			fields: change.fields,
			previous: change.previous
		})
		.returning({ id: capability_edits.id });

	return row.id;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** One writer at a time on a profile's history, for a read that decides a write. */
export async function lockChangeLog(tx: Transaction, profileId: number): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`change-log:${profileId}`}))`);
}

/** Equal once stored: the log is jsonb, and an empty column is null. */
function sameLogged(a: unknown, b: unknown): boolean {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Both halves of a change without the fields it left as they were. */
function onlyChanged(change: Pick<RecordedChange, 'fields' | 'previous'>) {
	const changed = Object.keys(change.fields).filter(
		(key) => !sameLogged(change.fields[key], change.previous[key])
	);
	const pick = (values: Record<string, unknown>) =>
		Object.fromEntries(changed.map((key) => [key, values[key] ?? null]));
	return { fields: pick(change.fields), previous: pick(change.previous), empty: !changed.length };
}

/**
 * Record a person's edit, as part of the session it belongs to.
 *
 * Fields save at every pause in typing. Each save on its own row made a history
 * of half-typed sentences, so one that follows soon on the last joins it: the
 * row keeps what each field said before the session, and takes what it says now.
 *
 * It joins only the item's newest row, and only when that is a standing edit of
 * the same kind. Anything between the two, an agent's change or a hide, has to
 * stay between them, or undoing in order would no longer work.
 *
 * A session that ends where it began leaves no row: there is nothing to undo.
 */
async function recordSessionEdit(change: RecordedChange): Promise<void> {
	const edit = onlyChanged(change);
	if (edit.empty) return;

	const section = change.action.slice(change.action.indexOf('_') + 1);
	const now = new Date();

	await db.transaction(async (tx) => {
		await lockChangeLog(tx, change.profileId);

		const [last] = await tx
			.select()
			.from(capability_edits)
			.where(
				and(
					eq(capability_edits.profile_id, change.profileId),
					sql`${capability_edits.target}->>'id' = ${String(change.target.id)}`,
					sql`substring(${capability_edits.capability} from position('_' in ${capability_edits.capability}) + 1) = ${section}`
				)
			)
			.orderBy(desc(capability_edits.id))
			.limit(1);

		const joins =
			!standsApart(change.target) &&
			last?.source === 'ui' &&
			last.capability === change.action &&
			!last.reverted_at &&
			withinSession(
				{ startedAt: last.date_created, lastAt: last.date_updated ?? last.date_created },
				now
			) &&
			!Object.keys(edit.fields).some(
				(key) =>
					replacedMost(edit.previous[key], edit.fields[key]) &&
					// The save a restore leads to: the restore has it on record.
					!(last.target.restored && sameLogged(last.fields[key], edit.fields[key]))
			);

		if (!joins) {
			await tx.insert(capability_edits).values({
				profile_id: change.profileId,
				source: change.source,
				capability: change.action,
				target: change.target,
				fields: edit.fields,
				previous: edit.previous,
				// The clock the next save is measured with.
				date_created: now
			});
			return;
		}

		const session = onlyChanged({
			fields: { ...last.fields, ...edit.fields },
			previous: { ...edit.previous, ...last.previous }
		});
		if (session.empty) {
			await tx.delete(capability_edits).where(eq(capability_edits.id, last.id));
			return;
		}
		await tx
			.update(capability_edits)
			.set({
				target: { ...change.target, ...(last.target.restored && { restored: true }) },
				fields: session.fields,
				previous: session.previous,
				date_updated: now
			})
			.where(eq(capability_edits.id, last.id));
	});
}

/**
 * Record that an older version is about to be put back, on a row of its own.
 *
 * The field saves the old text like any other edit, and that save would join the
 * session it interrupts: the text it replaced was in no version, and a restore
 * of the text the session began with even took the session's row away. The save
 * that follows joins this row instead, and changes nothing in it.
 *
 * Throws, so that a text is never replaced without having been kept.
 */
export async function recordRestore(change: RecordedChange): Promise<void> {
	await recordSessionEdit({ ...change, target: { ...change.target, restored: true } });
}

/**
 * Record without letting a logging failure become a write failure.
 *
 * For the callers inside `write.ts`, which have already written by the time
 * they get here. `recordChange` itself still throws, because
 * `executeCapability` wants to know: it logs before returning to a caller that
 * has not yet reported success.
 */
export async function recordChangeQuietly(change: RecordedChange): Promise<void> {
	try {
		if (change.source === 'ui' && change.action.startsWith('edit_')) {
			await recordSessionEdit(change);
		} else {
			await recordChange(change);
		}
	} catch (e) {
		console.error('[change-log] could not record a change:', e);
	}
}
