/**
 * Whether the match queue may score a pair now: the two questions the matcher
 * loop asks before a cycle, for the jobs that reach a score without it.
 *
 * The queue asked neither, and scoring on Jev asks nothing itself, so every job
 * added by hand or over MCP was scored at a zero balance (SEC-023).
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { describeSpendBlock, getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import { getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import { notifyOutOfCredits } from './out-of-credits-notice.ts';

/** What an account needs left for a match to start: the dearest one costs about half of it. */
export const MIN_MATCH_CREDITS = 5;

/**
 * Why this profile's owner may not have a job scored now, or null. The pair
 * keeps no score, so the matcher loop takes it up once the reason is gone.
 *
 * Without the loop's idle rule: someone adding a job is using the account. A
 * scoring the house pays for skips the balance, which is the owner's.
 */
export async function queuedMatchBlock(
	profileId: number,
	opts: { houseCharge?: boolean } = {}
): Promise<string | null> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { user_id: true }
	});
	if (!profile?.user_id) return null;

	// Before the balance, which throws for an owner who no longer exists.
	const eligibility = await getSpendEligibility(profile.user_id);
	if (!eligibility.allowed) return describeSpendBlock(eligibility.reason);
	if (opts.houseCharge) return null;

	const balance = await getBalance(profile.user_id, { background: true });
	if (balance.available >= MIN_MATCH_CREDITS) return null;
	await notifyOutOfCredits(profile.user_id, balance);
	return outOfCreditsMessage(balance);
}
