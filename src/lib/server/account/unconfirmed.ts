/**
 * Accounts whose address was never confirmed, removed after some days.
 *
 * Nobody can sign in to one, so it holds nothing of its maker's. It does hold the
 * mailbox, which takes one account, and it can ask for new links, which all
 * sign-ups share a number a day of (`auth/signup-room.ts`, SEC-132).
 *
 * The days count from the last change an admin made to the account, if there was
 * one: an approval mails a new link, and that one must not lead to nothing.
 * `SJS_UNCONFIRMED_ACCOUNT_DAYS` sets them, 0 keeps the accounts.
 */

import { and, eq, isNull, not, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, users, verifications } from '#lib/server/db/schema.ts';
import { unconfirmedAccountDays } from '#lib/server/auth/registration.ts';
import { accountRef, eraseAccount, type ReapAccountsResult } from './delete.ts';

/**
 * Made by a sign-up, never confirmed and never used. An account from before
 * confirming was asked for can be in use without it, hence the last two. One that
 * is suspended stays, or its address could sign up anew, and so does one that an
 * invite is out for.
 */
function neverConfirmed(before: Date) {
	return and(
		or(isNull(users.emailVerified), eq(users.emailVerified, false)),
		sql`GREATEST(${users.createdAt}, ${users.updatedAt}) < ${before.toISOString()}::timestamptz`,
		eq(users.is_demo, false),
		eq(users.is_demo_template, false),
		eq(users.is_admin, false),
		eq(users.is_staff, false),
		isNull(users.suspended_at),
		isNull(users.deletion_requested_at),
		isNull(users.last_seen_at),
		not(sql`EXISTS (SELECT 1 FROM ${profiles} p WHERE p.user_id = ${users.id})`),
		not(
			sql`EXISTS (SELECT 1 FROM ${verifications} v WHERE v."expiresAt" > now()
				AND position('"accountId":"' || ${users.id} || '"' in v.value) > 0)`
		)
	);
}

export async function removeUnconfirmedAccounts(
	opts: { days?: number; now?: Date; limit?: number } = {}
): Promise<ReapAccountsResult> {
	const days = opts.days ?? unconfirmedAccountDays();
	const result: ReapAccountsResult = { due: 0, erased: 0, failed: [] };
	if (days <= 0) return result;
	const now = opts.now ?? new Date();
	const due = neverConfirmed(new Date(now.getTime() - days * 86_400_000));

	const found = await db
		.select({ id: users.id })
		.from(users)
		.where(due)
		.limit(opts.limit ?? 1000);
	result.due = found.length;

	for (const { id } of found) {
		try {
			// Somebody may confirm it at this moment. Taken in one statement, it is
			// either theirs and stays, or shut before it is confirmed.
			const taken = await db
				.update(users)
				.set({ deletion_requested_at: now })
				.where(and(eq(users.id, id), due))
				.returning({ id: users.id });
			if (taken.length === 0) {
				result.due--;
				continue;
			}
			await eraseAccount(id, { by: 'unconfirmed' });
			result.erased++;
		} catch (err) {
			result.failed.push({
				accountRef: accountRef(id),
				error: err instanceof Error ? err.message : String(err)
			});
			// For tomorrow's pass. Where this fails too, the sweep of accounts that
			// asked to be deleted takes it after their grace.
			await db
				.update(users)
				.set({ deletion_requested_at: null })
				.where(eq(users.id, id))
				.catch(() => {});
		}
	}
	return result;
}
