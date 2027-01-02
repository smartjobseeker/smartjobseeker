/**
 * What the import list shows about the jobs this server finds by itself
 * (sjs-ops planning/CORPUS-MATCHING.md). It stands among the imports because
 * it is one more place jobs come from, but it is no `search_tasks` row: it has
 * no keywords, site, schedule or cost, and there is one per profile, on or off.
 */
import { dbDirect as db, and, count, eq, gt, sql } from '#lib/server/db/index.ts';
import { job_importers } from '#lib/server/db/schema.ts';
import { dailyJobsPauseAt } from '#lib/server/job/daily-jobs.ts';
import { firstPicksLeft } from '#lib/server/job/first-picks.ts';
import { jobPicksOn } from '#lib/server/job/job-picks.ts';
import { readMatchPreferences } from '#lib/server/job/match-preferences.ts';
import { getProfileSkills } from '#lib/server/job/match-utils.ts';

export interface DailyPicks {
	enabled: boolean;
	/** What has to be filled in before any can be found, or null. */
	needs: 'preferences' | 'skills' | null;
	/** The last time it brought jobs in, and how many. */
	last: { at: Date; jobs: number } | null;
	/** Whether the first time is a batch of up to fifty (job/first-picks.ts). */
	startsWithBatch: boolean;
	/** They pause two weeks after the last visit (job/daily-jobs.ts). */
	pausesWhenAway: boolean;
}

/** One night's picks are made within this; the next night's come later than it. */
const ONE_ROUND_MS = 12 * 3_600_000;

/** Null where this server finds none, so the list has no such row. */
export async function dailyPicks(profileId: number, userId: string): Promise<DailyPicks | null> {
	if (!jobPicksOn()) return null;
	const picked = and(eq(job_importers.profile_id, profileId), eq(job_importers.source, 'corpus'));
	const [config, skills, batchLeft, pauseAt, newest] = await Promise.all([
		readMatchPreferences(profileId),
		getProfileSkills(profileId),
		firstPicksLeft(userId),
		dailyJobsPauseAt(userId),
		db.query.job_importers.findFirst({
			where: picked,
			orderBy: sql`${job_importers.date_created} DESC NULLS LAST`,
			columns: { date_created: true }
		})
	]);

	let last: DailyPicks['last'] = null;
	if (newest?.date_created) {
		const at = newest.date_created;
		const since = new Date(at.getTime() - ONE_ROUND_MS);
		const [{ jobs }] = await db
			.select({ jobs: count() })
			.from(job_importers)
			.where(and(picked, gt(job_importers.date_created, since)));
		last = { at, jobs };
	}

	return {
		enabled: config.corpus_picks_enabled,
		needs:
			!config.work_location?.length || !config.job_types?.length
				? 'preferences'
				: skills.length === 0
					? 'skills'
					: null,
		last,
		startsWithBatch: !last && batchLeft,
		pausesWhenAway: pauseAt !== null
	};
}
