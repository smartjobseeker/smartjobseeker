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
import { dbDirect as db, and, count, eq } from '#lib/server/db/index.ts';
import { job_importers, job_matches } from '#lib/server/db/schema.ts';
import { getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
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
 * Start the batch. `running` when it was started before and is not done, null
 * when this profile gets none now: it has had jobs found for it already, has not
 * said what it wants, or its account has started too many lately.
 */
export async function startFirstPicks(
	userId: string,
	profileId: number
): Promise<'started' | 'running' | null> {
	if (!jobPicksOn()) return null;
	const [settings, [picked], account] = await Promise.all([
		readMatchPreferences(profileId),
		db.select({ id: job_importers.id }).from(job_importers).where(picksOf(profileId)).limit(1),
		getSpendEligibility(userId)
	]);
	if (!settings.corpus_picks_enabled || picked || !account.allowed) return null;
	if (!settings.work_location.length || !settings.job_types.length) return null;
	if (await firstPicksProgress(profileId)) return 'running';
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
