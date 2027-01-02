/**
 * The jobs this server finds for somebody every day (job-picks.ts), as far as their
 * account goes. We pay for every one of them, so a free account gets them only while
 * somebody uses it (sjs-ops planning/USAGE-PRICES.md).
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';
import { jobPicksOn } from './job-picks.ts';

/** How long a free account gets its daily jobs after the last visit. */
export const FREE_DAILY_JOBS_DAYS = 14;

const DAY_MS = 86_400_000;

/**
 * When an account's daily jobs pause if nobody comes back before then, or null when
 * they don't: on a paid plan they go on like its other background work
 * (account/spend-eligibility). On the free one they stop two weeks after the last
 * visit, also for someone who gets them by email: we can't tell whether that is still
 * read, and the email says so a week ahead (email/digest.ts). The next visit starts
 * them again.
 */
export async function dailyJobsPauseAt(userId: string): Promise<Date | null> {
	if (!jobPicksOn() || (await getActiveSubscription(userId)).plan !== 'free') return null;
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { last_seen_at: true, createdAt: true }
	});
	const seen = user?.last_seen_at ?? user?.createdAt;
	return seen ? new Date(seen.getTime() + FREE_DAILY_JOBS_DAYS * DAY_MS) : null;
}
