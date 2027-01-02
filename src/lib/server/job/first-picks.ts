/**
 * A new profile's first batch of jobs (sjs-ops planning/CORPUS-MATCHING.md): up
 * to fifty from the career sites and job boards this server reads, started the
 * moment someone has said what they are looking for. The job list shows them as
 * they come in, because a list of jobs that fit is what makes the rest of the
 * app worth setting up.
 *
 * The worker finds them (cloud `corpus-match/`). It also starts a batch here
 * itself, for settings that were saved anywhere else.
 */
import { dbDirect as db, and, count, eq, ne } from '#lib/server/db/index.ts';
import { job_importers, job_matches, profiles, users } from '#lib/server/db/schema.ts';
import { getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import { freePlanHasRoom } from '#lib/server/billing/credits.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';
import { jobPicksOn } from '#lib/server/job/job-picks.ts';
import { readMatchPreferences } from '#lib/server/job/match-preferences.ts';
import { firstPicksRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import {
	enqueueFirstPicks,
	firstPicksProgress,
	type FirstPicksProgress
} from '#lib/server/queue/corpus-match-queue.ts';
import { withDeadline } from '#lib/server/queue/redis-fail-open.ts';

/** A queue command waits for Redis to come back, however long that takes. A page does not. */
const QUEUE_WAIT_MS = 1_000;

const picksOf = (profileId: number) =>
	and(eq(job_importers.profile_id, profileId), eq(job_importers.source, 'corpus'));

/**
 * Whether a free account had its batch: it gets one, whatever profiles it makes or
 * deletes after that. We pay for it, and whoever made one profile after another got
 * fifty jobs each time. On a paid plan every new profile has one.
 */
async function hadItsBatch(userId: string): Promise<boolean> {
	if ((await getActiveSubscription(userId)).plan !== 'free') return false;
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { first_picks_at: true }
	});
	return user?.first_picks_at != null;
}

/** Whether another profile of a free account has its batch on the way, which is then the one. */
async function otherRuns(userId: string, profileId: number): Promise<boolean> {
	if ((await getActiveSubscription(userId)).plan !== 'free') return false;
	const others = await db
		.select({ id: profiles.id })
		.from(profiles)
		.where(and(eq(profiles.user_id, userId), ne(profiles.id, profileId)));
	for (const { id } of others) if (await firstPicksProgress(id)) return true;
	return false;
}

/** Whether a new profile of this account would get a first batch, for a page that promises it. */
export async function firstPicksLeft(userId: string): Promise<boolean> {
	return jobPicksOn() && !(await hadItsBatch(userId));
}

export type FirstPicksStart = 'started' | 'running' | 'used';

/**
 * Start the batch. `running` when it was started before and is not done, `used` when
 * the account had the one it gets, so that this profile starts with its daily jobs.
 * Null when this profile gets none now: it has had jobs found for it already, has not
 * said what it wants, its account has started too many lately, or free accounts have
 * used what we spend on them in a day. The worker asks again for the last two.
 */
export async function startFirstPicks(
	userId: string,
	profileId: number
): Promise<FirstPicksStart | null> {
	if (!jobPicksOn()) return null;
	const [settings, [picked], account] = await Promise.all([
		readMatchPreferences(profileId),
		db.select({ id: job_importers.id }).from(job_importers).where(picksOf(profileId)).limit(1),
		getSpendEligibility(userId)
	]);
	if (!settings.corpus_picks_enabled || picked || !account.allowed) return null;
	if (!settings.work_location.length || !settings.job_types.length) return null;
	if (await firstPicksProgress(profileId)) return 'running';
	if (await hadItsBatch(userId)) return 'used';
	if ((await otherRuns(userId, profileId)) || !(await freePlanHasRoom(userId))) return null;
	if (!(await firstPicksRateLimiter.consumeKey(userId))) return null;
	await enqueueFirstPicks(profileId);
	return 'started';
}

/** `startFirstPicks` for a page: null too when the queue does not answer. The worker starts it then. */
export async function startFirstPicksNow(userId: string, profileId: number) {
	return withDeadline(
		startFirstPicks(userId, profileId).catch((err: unknown) => {
			console.warn('[first picks] could not start:', err instanceof Error ? err.message : err);
			return null;
		}),
		2 * QUEUE_WAIT_MS
	);
}

export interface FirstPicks {
	/** Set while the batch waits or runs, and empty until its openings have been ranked. */
	running: Partial<FirstPicksProgress> | null;
	/** Jobs found for the profile so far, and how many of them have been scored. */
	found: number;
	scored: number;
}

/** How a profile's first batch stands, or null where this server finds no jobs itself. */
export async function firstPicks(profileId: number): Promise<FirstPicks | null> {
	if (!jobPicksOn()) return null;
	// The batch first: counted the other way round, its last jobs could come in
	// between the two, and the page would stop looking with them missing.
	const running = await withDeadline(
		firstPicksProgress(profileId).catch(() => null),
		QUEUE_WAIT_MS
	);
	const [{ found, scored }] = await db
		.select({ found: count(), scored: count(job_matches.id) })
		.from(job_importers)
		.leftJoin(
			job_matches,
			and(
				eq(job_matches.job_id, job_importers.job_id),
				eq(job_matches.profile_id, job_importers.profile_id)
			)
		)
		.where(picksOf(profileId));
	return { running, found, scored };
}
