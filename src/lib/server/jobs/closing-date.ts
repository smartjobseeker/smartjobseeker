/**
 * The closing date `extract_job_data` read from a posting, as the
 * `jobs.closes_on` column stores it (YYYY-MM-DD), or null.
 *
 * The model returns "YYYY-MM-DD", or "MM-DD" when the posting gives a day and
 * month but no year ("Apply by 14 March"). It is told never to guess the
 * year, because it does not know today's date; this does. A yearless date is
 * the next one on or after today: a mail that says "respond before 14 March"
 * is read in the weeks before it, not a year after.
 *
 * Anything else is dropped rather than stored: a date that does not exist
 * (02-30), or one so far from today that it is a misread (a founding year, a
 * contract end in 2031).
 */

/** How far from today a stated closing date may be before it reads as a misread. */
const YEARS_BACK = 1;
const YEARS_AHEAD = 2;

function isoDay(year: number, month: number, day: number): string | null {
	const d = new Date(Date.UTC(year, month - 1, day));
	if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
		return null;
	}
	return d.toISOString().slice(0, 10);
}

export function closingDateOrNull(raw: unknown, now: Date = new Date()): string | null {
	if (typeof raw !== 'string') return null;
	const value = raw.trim();
	const today = now.toISOString().slice(0, 10);
	const thisYear = now.getUTCFullYear();

	const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (full) {
		const year = Number(full[1]);
		if (year < thisYear - YEARS_BACK || year > thisYear + YEARS_AHEAD) return null;
		return isoDay(year, Number(full[2]), Number(full[3]));
	}

	const yearless = /^(?:--)?(\d{2})-(\d{2})$/.exec(value);
	if (yearless) {
		const month = Number(yearless[1]);
		const day = Number(yearless[2]);
		const thisOne = isoDay(thisYear, month, day);
		if (thisOne && thisOne >= today) return thisOne;
		// 29 February in a year without one: the next year that has it is too
		// far to be what a mail meant, so it is dropped with the rest.
		return isoDay(thisYear + 1, month, day);
	}

	return null;
}
