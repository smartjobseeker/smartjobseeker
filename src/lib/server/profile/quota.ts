/**
 * The plan's profile limit, as a form-action refusal.
 *
 * `requireProfileQuota` throws a 403 like the other billing guards, which is
 * right for an API endpoint and wrong for a form action: a thrown error
 * replaces the page with the error page, while every creation form here
 * already renders `form.error` next to the field. So the actions call this and
 * return what it gives them.
 *
 * Checked in the route rather than inside `importProfileFromJson` /
 * `importExportData`, because those also create the demo clone and the seed
 * scripts' profiles, which are not a user spending their plan.
 *
 * It is the early answer, before a file is read or a model called. What holds
 * the limit is `withinProfileLimit`, around the insert.
 */
import { sql } from 'drizzle-orm';
import { fail, isHttpError, type ActionFailure } from '@sveltejs/kit';
import { requireProfileQuota } from '#lib/server/billing/require-profile-quota.ts';
import { dbDirect, inDirectTransaction } from '#lib/server/db/index.ts';

export async function profileQuotaFailure(
	userId: string
): Promise<ActionFailure<{ error: string }> | null> {
	try {
		await requireProfileQuota(userId, 1);
		return null;
	} catch (e) {
		if (isHttpError(e)) return fail(e.status, { error: e.body.message });
		throw e;
	}
}

/**
 * Make a profile within the plan's limit, or throw the guard's 403.
 *
 * Counting and making are one transaction under a lock per account, so of two
 * sent at once the second is counted after the first is there (SEC-056). What
 * `create` may not do inside a transaction: ambient-transaction.ts.
 */
export function withinProfileLimit<T>(userId: string, create: () => Promise<T>): Promise<T> {
	return inDirectTransaction(async () => {
		await dbDirect.execute(
			sql`SELECT pg_advisory_xact_lock(hashtext(${`profile-quota:${userId}`}))`
		);
		await requireProfileQuota(userId, 1);
		return create();
	});
}
