/**
 * Pure scheduling and retry-delay helpers for the worker — timezone-aware
 * preferred-hour computation, next-run calculation for periodic scrape
 * tasks, and exponential-backoff with full jitter for retry loops.
 *
 * Kept pure (depend only on `new Date()` for the current moment and
 * `Math.random()` for jitter, no DB or IO) so they're unit-testable with
 * vitest fake timers and `vi.spyOn(Math, "random")`.
 */

import { nextSlotAtHour } from '#lib/server/utils/zoned-hour.ts';

// ============================================================================
// Retry-delay calculation (exponential backoff with full jitter)
// ============================================================================

const DESKTOP_SCRAPER_BASE_DELAY_MS = 5_000;
const DESKTOP_SCRAPER_MAX_DELAY_MS = 60_000;

/**
 * Compute the delay before the Nth retry attempt for the desktop scraper.
 * Uses exponential backoff (5s, 10s, 20s, 40s, 60s …) capped at
 * {@link DESKTOP_SCRAPER_MAX_DELAY_MS}, then full jitter on top —
 * `Math.random() * capped` — to avoid thundering herd when many runs retry
 * together.
 *
 * `attempt` is 1-indexed (the first retry is attempt 1, not 0).
 */
export function desktopScraperRetryDelayMs(attempt: number): number {
	const exp = DESKTOP_SCRAPER_BASE_DELAY_MS * 2 ** (attempt - 1);
	const capped = Math.min(exp, DESKTOP_SCRAPER_MAX_DELAY_MS);
	return Math.floor(Math.random() * capped);
}

// ============================================================================
// Timezone-aware scheduling
// ============================================================================

/**
 * Get the current hour (0-23) in a given IANA timezone.
 * Returns the hour in UTC if the timezone is invalid or not provided.
 */
export function getCurrentHourInTimezone(timezone: string | null): number {
	if (!timezone) return new Date().getUTCHours();
	try {
		const str = new Date().toLocaleString('en-US', {
			timeZone: timezone,
			hour: 'numeric',
			hour12: false
		});
		return parseInt(str, 10);
	} catch {
		return new Date().getUTCHours();
	}
}

/**
 * Calculate the next scheduled run at the preferred hour in the user's timezone.
 *
 * - For sub-daily intervals (intervalHours < 24), the next run is today at
 *   the preferred hour if that's still in the future, otherwise tomorrow.
 * - For multi-day intervals (e.g. 168h = 1 week), that slot is moved
 *   `floor(intervalHours/24) - 1` days on, so a weekly task that ran at its
 *   hour on Monday is next due at that hour the Monday after.
 *
 * The hour is interpreted in the supplied IANA timezone, but the returned
 * Date is the absolute UTC instant when that local hour will next occur.
 */
export function calculateNextScheduledRun(
	intervalHours: number,
	preferredHour: number,
	timezone: string
): Date {
	// The first slot still ahead, then the days the interval adds to it. The
	// days used to be added to today first, and tomorrow was only tried when
	// that landed in the past, which it only does at one day. The scheduler
	// asks seconds after the preferred hour, so "every 2 days" ran daily and
	// "weekly" every six.
	const extraDays = Math.max(0, Math.floor(intervalHours / 24) - 1);
	return nextSlotAtHour(preferredHour, timezone, extraDays);
}

// ============================================================================
// Device rate budget for a scheduled run
// ============================================================================

/**
 * What the scheduler does with a due task once the device's rate budget
 * (oss `device-rate-budget.ts`) has answered.
 *
 * - `run`: within every limit.
 * - `wait`: the device started a run moments ago. The task stays due and the
 *   next cycle asks again, so several tasks due at the same hour go out a few
 *   minutes apart instead of all at once.
 * - `defer`: a daily limit. Asking again every minute would not help, so the
 *   task moves to its next slot.
 */
export function scheduledBudgetAction(budget: {
	allowed: boolean;
	reason?: string;
}): 'run' | 'wait' | 'defer' {
	if (budget.allowed) return 'run';
	return budget.reason === 'device_spacing' ? 'wait' : 'defer';
}
