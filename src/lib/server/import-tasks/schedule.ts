import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { firstKnownTimezone, nextSlotAtHour } from '#lib/server/utils/zoned-hour.ts';
import { calculateNextScheduledRun } from '#lib/server/worker/scheduling.ts';
import { spreadRunSlot } from '#lib/import-tasks/run-spread.ts';

/** The hour a schedule runs at when nobody picked one; the column's default too. */
export const DEFAULT_SCHEDULE_HOUR = 9;

/**
 * When a schedule that was just set, or moved to another hour, first runs: at
 * the next such hour in the user's time zone, whatever the interval. The worker
 * spaces the runs after that.
 */
export async function firstScheduledRun(
	userId: string,
	hour: number,
	fetchMode: string | null | undefined
): Promise<Date> {
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { timezone: true }
	});
	return spreadRunSlot(nextSlotAtHour(hour, user?.timezone || 'UTC'), fetchMode);
}

/** What of a task decides when its schedule next runs. */
export interface TaskSchedule {
	schedule_interval_hours: number | null;
	schedule_preferred_hour: number | null;
	profile: {
		user_id: string | null;
		location_timezone: string | null;
		browser_timezone: string | null;
	} | null;
	job_platform: { fetch_mode: string | null } | null;
}

/**
 * The next slot of a running schedule, by its own interval and hour. The time
 * zone is the user's setting, then the profile's location, then the browser's,
 * then UTC.
 */
export async function nextRegularRun(task: TaskSchedule): Promise<Date> {
	const user = task.profile?.user_id
		? await db.query.users.findFirst({
				where: eq(users.id, task.profile.user_id),
				columns: { timezone: true }
			})
		: null;
	const timezone = firstKnownTimezone(
		user?.timezone,
		task.profile?.location_timezone,
		task.profile?.browser_timezone
	);
	return spreadRunSlot(
		calculateNextScheduledRun(
			task.schedule_interval_hours ?? 24,
			task.schedule_preferred_hour ?? DEFAULT_SCHEDULE_HOUR,
			timezone
		),
		task.job_platform?.fetch_mode
	);
}
