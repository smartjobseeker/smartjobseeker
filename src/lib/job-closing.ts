/**
 * How a job's closing date (`jobs.closes_on`, YYYY-MM-DD) reads beside it:
 * on the job page and on its card in the list.
 *
 * Counted in whole calendar days in UTC, the way the column is stored, so
 * "closes today" does not turn into "closed" at some hour of the afternoon.
 */

export type ClosingTone = 'closed' | 'soon' | 'open';

export interface Closing {
	/** "Closes in 3 days", "Closes today", "Closed Mar 14". */
	text: string;
	tone: ClosingTone;
	/** Days from today; negative once it has passed. */
	days: number;
}

/** A week or less counts as soon. */
const SOON_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

function monthDay(iso: string): string {
	return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});
}

export function jobClosing(
	closesOn: string | null | undefined,
	now: Date = new Date()
): Closing | null {
	if (!closesOn || !/^\d{4}-\d{2}-\d{2}$/.test(closesOn)) return null;
	const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
	const days = Math.round((Date.parse(`${closesOn}T00:00:00Z`) - today) / DAY_MS);
	if (Number.isNaN(days)) return null;
	if (days < 0) return { text: `Closed ${monthDay(closesOn)}`, tone: 'closed', days };
	if (days === 0) return { text: 'Closes today', tone: 'soon', days };
	if (days === 1) return { text: 'Closes tomorrow', tone: 'soon', days };
	if (days <= SOON_DAYS) return { text: `Closes in ${days} days`, tone: 'soon', days };
	return { text: `Closes ${monthDay(closesOn)}`, tone: 'open', days };
}
