/** The intervals a schedule may have, in days. The task form offers the same. */
export const SCHEDULE_DAYS = [1, 2, 3, 5, 7, 14];

/**
 * A schedule as a person reads it: "every 3 days around 9:00 AM". A browser
 * import starts somewhere in the hour (run-spread.ts), a feed at the hour.
 */
export function scheduleWords(intervalHours: number, hour: number, isFeed: boolean): string {
	const days = intervalHours / 24;
	const often =
		days >= 14
			? `every ${days / 7} weeks`
			: days >= 7
				? 'every week'
				: days > 1
					? `every ${days} days`
					: 'every day';
	const h12 = hour % 12 || 12;
	return `${often} ${isFeed ? 'at' : 'around'} ${h12}:00 ${hour < 12 ? 'AM' : 'PM'}`;
}
