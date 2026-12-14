/**
 * End the record of admin access after its window.
 *
 * The record (./log.ts) exists to answer, after the fact, whether an account
 * was opened and by whom. Those questions come late: a complaint arrives
 * months after the visit it is about, and a break-in is often found long
 * after it happened. A year covers that. Past it a row keeps where the admin
 * signed in from and which accounts they looked at for no question anyone
 * still asks, so it is deleted.
 *
 * `SJS_ADMIN_ACCESS_LOG_DAYS` sets the window and 0 keeps everything. This is
 * the only delete the table has.
 *
 * Deletion is NOT reversible. Idempotent: a repeat pass finds nothing.
 */

import { inArray, lt } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { admin_access_log } from '#lib/server/db/schema.ts';

export interface AdminAccessRetentionResult {
	rowsDeleted: number;
	/** True when the batch limit was hit, so rows past the window remain. */
	moreRemaining: boolean;
}

export const DEFAULT_RETENTION_DAYS = 365;
export const DEFAULT_BATCH_LIMIT = 20_000;

/**
 * The window in days, from `SJS_ADMIN_ACCESS_LOG_DAYS`. 0 keeps everything.
 * Anything that is not a whole number of days falls back to the default: a
 * typo must not turn into "delete at once" or "keep for ever".
 */
export function adminAccessRetentionDays(
	raw: string | undefined = process.env.SJS_ADMIN_ACCESS_LOG_DAYS
): number {
	if (raw === undefined || raw.trim() === '') return DEFAULT_RETENTION_DAYS;
	const days = Number(raw);
	return Number.isInteger(days) && days >= 0 ? days : DEFAULT_RETENTION_DAYS;
}

export async function pruneAdminAccessLog(opts: {
	/** Rows older than this are deleted. */
	days: number;
	/** Cap on rows per pass; the caller's schedule catches up. */
	limit?: number;
	/** Test seam. */
	now?: Date;
}): Promise<AdminAccessRetentionResult> {
	const limit = opts.limit ?? DEFAULT_BATCH_LIMIT;
	const cutoff = new Date((opts.now ?? new Date()).getTime() - opts.days * 24 * 60 * 60 * 1000);

	// By primary key, like the prunes next door: Postgres has no DELETE ... LIMIT.
	const batch = await db
		.select({ id: admin_access_log.id })
		.from(admin_access_log)
		.where(lt(admin_access_log.created_at, cutoff))
		.limit(limit);

	if (batch.length === 0) return { rowsDeleted: 0, moreRemaining: false };

	const ids = batch.map((r) => r.id);
	const res = await db.delete(admin_access_log).where(inArray(admin_access_log.id, ids));

	return {
		rowsDeleted: res.rowCount ?? ids.length,
		moreRemaining: batch.length === limit
	};
}
