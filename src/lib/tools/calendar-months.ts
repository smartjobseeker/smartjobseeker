/**
 * `from` plus whole months, in UTC. A month without that day takes its last one:
 * 31 January plus one month is 28 February, and plus two is 31 March. Count from
 * the first date each time, or the day that was lost stays lost.
 */
export function addCalendarMonths(from: Date, months: number): Date {
	const to = new Date(from);
	const day = to.getUTCDate();
	to.setUTCDate(1);
	to.setUTCMonth(to.getUTCMonth() + months);
	const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
	to.setUTCDate(Math.min(day, lastDay));
	return to;
}
