/**
 * Delete email tickets past the retention window.
 *
 * A ticket that came in by mail goes, with its whole thread, once its last
 * message (either way) is older than the window: SJS_SUPPORT_RETENTION_DAYS,
 * a year by default, the period the privacy policy states. One marked spam
 * goes after SPAM_RETENTION_DAYS, the window of the inbound mail log.
 *
 * Feedback written in the app is not touched: it belongs to an account and
 * goes when the account does (`account/delete.ts`).
 *
 * The replies go with the ticket by foreign key. Deletion is not reversible,
 * and a repeat pass finds nothing.
 */

import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { user_feedback } from '#lib/server/db/schema.ts';

export const DEFAULT_SUPPORT_RETENTION_DAYS = 365;
export const SPAM_RETENTION_DAYS = 30;
const BATCH_LIMIT = 5_000;

export interface SupportRetentionResult {
	ticketsDeleted: number;
	moreRemaining: boolean;
}

function daysAgo(days: number): Date {
	return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

export async function pruneSupportTickets(opts: {
	days: number;
	spamDays?: number;
	limit?: number;
}): Promise<SupportRetentionResult> {
	const limit = opts.limit ?? BATCH_LIMIT;
	const lastActivity = sql`coalesce(${user_feedback.last_message_at}, ${user_feedback.date_created})`;

	const batch = await db
		.select({ id: user_feedback.id })
		.from(user_feedback)
		.where(
			and(
				eq(user_feedback.channel, 'email'),
				or(
					lt(lastActivity, daysAgo(opts.days)),
					and(
						eq(user_feedback.status, 'spam'),
						lt(lastActivity, daysAgo(opts.spamDays ?? SPAM_RETENTION_DAYS))
					)
				)
			)
		)
		.limit(limit);

	if (batch.length === 0) return { ticketsDeleted: 0, moreRemaining: false };
	const ids = batch.map((r) => r.id);
	const res = await db.delete(user_feedback).where(inArray(user_feedback.id, ids));
	return { ticketsDeleted: res.rowCount ?? ids.length, moreRemaining: batch.length === limit };
}
