import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { nextSlotAtHour } from '#lib/server/utils/zoned-hour.ts';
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
