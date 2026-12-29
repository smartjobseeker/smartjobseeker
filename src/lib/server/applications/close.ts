/**
 * Closing applications from the list, and taking it back.
 *
 * For the ones that went quiet (`isIdle`): by the time there are a dozen,
 * opening each to set its ending is the work that kept them from being closed.
 *
 * Each still goes through `writeApplicationStatus`, so each gets its own
 * timeline row, and an undo takes that row back.
 */

import { db } from '#lib/server/db/index.ts';
import { and, eq, inArray } from 'drizzle-orm';
import { applications } from '#lib/server/db/schema.ts';
import { isIdle } from '#lib/application-ranking.ts';
import { canEndUnsent, isFinishedStatus, statusLabels } from '#lib/application-status.ts';
import { attachLastActivity } from './activity.ts';
import { revertApplicationStatus, writeApplicationStatus } from './status.ts';

/** What one application was before it was closed. */
export interface ClosedApplication {
	id: number;
	status: string;
	step: string | null;
	/** Its `date_updated`, ISO. Put back, or an undo would count as working on it. */
	updated: string | null;
	/** When it was closed, ISO. What was changed after that is newer than `updated`. */
	closedAt: string;
}

/** What an undo needs to know of one before it is closed. */
const CLOSED_FROM = { id: true, status: true, status_step: true, date_updated: true } as const;

/** Close one, answering with what it was, or null when it is gone. */
async function closeOne(
	row: { id: number; status: string; status_step: string | null; date_updated: Date | null },
	profileId: number,
	status: string
): Promise<ClosedApplication | null> {
	const written = await writeApplicationStatus(row.id, profileId, {
		status,
		step: null,
		description: null
	});
	if (!written) return null;
	return {
		id: row.id,
		status: row.status,
		step: row.status_step,
		updated: row.date_updated?.toISOString() ?? null,
		closedAt: new Date().toISOString()
	};
}

/** A sane bound on one request; a profile's applications number in the tens. */
const MAX_AT_ONCE = 500;

/**
 * The endings offered for several at once: the two that can come before an
 * application went out. "Not selected" and "Accepted" say it was sent, and
 * writing one fills in today as the applied date of every draft among them.
 */
export function isClosingStatus(status: unknown): status is string {
	return typeof status === 'string' && canEndUnsent(status);
}

/**
 * Close the ones that are this profile's and still gone quiet. Anything else is
 * left alone: a page open since yesterday must not overwrite an ending set
 * since, nor close one that was picked up again.
 *
 * Each is written by itself, so one that fails leaves the others closed. It
 * stops there and answers with those, or they could not be undone.
 */
export async function closeApplications(
	ids: number[],
	profileId: number,
	status: string
): Promise<ClosedApplication[]> {
	const rows = await db.query.applications.findMany({
		where: and(
			inArray(applications.id, ids.slice(0, MAX_AT_ONCE)),
			eq(applications.profile_id, profileId)
		),
		columns: {
			...CLOSED_FROM,
			interview_rounds: true,
			snoozed_until: true,
			application_sent_date: true,
			date_created: true
		}
	});

	const closed: ClosedApplication[] = [];
	for (const row of await attachLastActivity(rows)) {
		if (!isIdle(row)) continue;
		try {
			const was = await closeOne(row, profileId, status);
			if (was) closed.push(was);
		} catch (err) {
			if (closed.length === 0) throw err;
			console.error('[close-applications] stopped at', row.id, err);
			break;
		}
	}
	return closed;
}

/**
 * Discontinue one from its menu in the list, gone quiet or not. Null when it is
 * not this profile's or already has an ending, which this must not overwrite.
 */
export async function discontinueApplication(
	id: number,
	profileId: number
): Promise<ClosedApplication | null> {
	const row = await db.query.applications.findFirst({
		where: and(eq(applications.id, id), eq(applications.profile_id, profileId)),
		columns: CLOSED_FROM
	});
	if (!row || isFinishedStatus(row.status)) return null;
	return closeOne(row, profileId, 'withdrawn');
}

/** Read back what `closeApplications` answered, or null when it is not that. */
export function parseClosed(value: unknown): ClosedApplication[] | null {
	if (typeof value !== 'string') return null;
	let list: unknown;
	try {
		list = JSON.parse(value);
	} catch {
		return null;
	}
	if (!Array.isArray(list) || list.length > MAX_AT_ONCE) return null;

	const closed: ClosedApplication[] = [];
	for (const item of list) {
		if (!item || typeof item !== 'object') return null;
		const { id, status, step, updated, closedAt } = item as Record<string, unknown>;
		if (!Number.isInteger(id)) return null;
		if (typeof status !== 'string' || !Object.hasOwn(statusLabels, status)) return null;
		if (isFinishedStatus(status)) return null;
		if (step !== null && (typeof step !== 'string' || step.length > 255)) return null;
		if (updated !== null && (typeof updated !== 'string' || Number.isNaN(Date.parse(updated)))) {
			return null;
		}
		if (typeof closedAt !== 'string' || Number.isNaN(Date.parse(closedAt))) return null;
		closed.push({ id: id as number, status, step, updated, closedAt });
	}
	return closed;
}

/**
 * Put them back as they were, the ones that are still closed. Returns how many.
 *
 * One that was changed while it was closed keeps today as its `date_updated`:
 * somebody did work on it, so it has not gone quiet.
 */
export async function reopenApplications(
	closed: ClosedApplication[],
	profileId: number
): Promise<number> {
	if (closed.length === 0) return 0;
	const mine = and(
		inArray(
			applications.id,
			closed.map((app) => app.id)
		),
		eq(applications.profile_id, profileId)
	);
	const rows = await db.query.applications.findMany({
		where: mine,
		columns: { id: true, status: true, date_updated: true }
	});
	const stillClosed = new Map(
		rows.filter((r) => canEndUnsent(r.status)).map((r) => [r.id, r.date_updated])
	);

	let reopened = 0;
	for (const app of closed) {
		if (!stillClosed.has(app.id)) continue;
		const touched = stillClosed.get(app.id);
		const done = await revertApplicationStatus(app.id, profileId, {
			status: app.status,
			step: app.step,
			description: null
		});
		if (!done) continue;
		reopened++;
		if (touched && touched > new Date(app.closedAt)) continue;
		await db
			.update(applications)
			.set({ date_updated: app.updated ? new Date(app.updated) : null })
			.where(and(eq(applications.id, app.id), eq(applications.profile_id, profileId)));
	}
	return reopened;
}
