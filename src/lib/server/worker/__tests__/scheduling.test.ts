import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	calculateNextScheduledRun,
	desktopScraperRetryDelayMs,
	getCurrentHourInTimezone,
	scheduledBudgetAction
} from '../scheduling.js';

/**
 * Tests use vitest fake timers to pin "now" to a known instant. We deliberately
 * pick a moment in winter (no DST transitions) so tz arithmetic is stable.
 *
 * Anchor instant: 2026-01-15T12:00:00Z (Thu noon UTC)
 *   → 04:00 in America/Los_Angeles (PST = UTC-8)
 *   → 13:00 in Europe/Amsterdam     (CET = UTC+1)
 *   → 21:00 in Asia/Tokyo           (JST = UTC+9)
 */
const NOW = new Date('2026-01-15T12:00:00Z');

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('getCurrentHourInTimezone', () => {
	it('returns UTC hour when no timezone is given', () => {
		expect(getCurrentHourInTimezone(null)).toBe(12);
	});

	it('returns local hour for negative-offset zone (PST)', () => {
		expect(getCurrentHourInTimezone('America/Los_Angeles')).toBe(4);
	});

	it('returns local hour for positive-offset zone (CET)', () => {
		expect(getCurrentHourInTimezone('Europe/Amsterdam')).toBe(13);
	});

	it('returns local hour for far-east zone wrapping past midnight (JST)', () => {
		expect(getCurrentHourInTimezone('Asia/Tokyo')).toBe(21);
	});

	it('falls back to UTC hour for an invalid timezone', () => {
		expect(getCurrentHourInTimezone('Not/A_Real_Zone')).toBe(12);
	});
});

describe('calculateNextScheduledRun', () => {
	describe('sub-daily intervals (minDaysFromNow = 0)', () => {
		it("returns today at preferred hour when that's still in the future", () => {
			// Now: 13:00 in Amsterdam → preferred 18:00 today is in the future
			const next = calculateNextScheduledRun(24, 18, 'Europe/Amsterdam');
			// 18:00 CET = 17:00 UTC on Jan 15
			expect(next.toISOString()).toBe('2026-01-15T17:00:00.000Z');
		});

		it('rolls to tomorrow when preferred hour has already passed today', () => {
			// Now: 13:00 in Amsterdam → preferred 9:00 today is in the past
			const next = calculateNextScheduledRun(24, 9, 'Europe/Amsterdam');
			// Tomorrow Jan 16, 9:00 CET = 8:00 UTC
			expect(next.toISOString()).toBe('2026-01-16T08:00:00.000Z');
		});

		it("treats preferred hour equal to current hour as 'already passed' (rolls forward)", () => {
			// Now: 13:00 in Amsterdam → preferred 13:00 today rolls forward
			// (the comparison is `<=`, so equal means past).
			const next = calculateNextScheduledRun(24, 13, 'Europe/Amsterdam');
			expect(next.toISOString()).toBe('2026-01-16T12:00:00.000Z');
		});

		it('midnight scheduling (hour 0) wraps to next day correctly', () => {
			// Now: 13:00 in Amsterdam → preferred 0 already passed today
			const next = calculateNextScheduledRun(24, 0, 'Europe/Amsterdam');
			// Tomorrow Jan 16, 00:00 CET = Jan 15 23:00 UTC
			expect(next.toISOString()).toBe('2026-01-15T23:00:00.000Z');
		});
	});

	describe('multi-day intervals (skips days forward)', () => {
		// Now is 13:00 in Amsterdam, as it is for the scheduler: just past the
		// hour the task was due at. The next slot is tomorrow's, plus the days.
		it('weekly interval (168h) run after its hour is next due a week on', () => {
			const next = calculateNextScheduledRun(168, 9, 'Europe/Amsterdam');
			expect(next.toISOString()).toBe('2026-01-22T08:00:00.000Z');
		});

		it('48h interval run after its hour skips a day', () => {
			const next = calculateNextScheduledRun(48, 9, 'Europe/Amsterdam');
			expect(next.toISOString()).toBe('2026-01-17T08:00:00.000Z');
		});

		it('72h interval run after its hour skips two days', () => {
			const next = calculateNextScheduledRun(72, 9, 'Europe/Amsterdam');
			expect(next.toISOString()).toBe('2026-01-18T08:00:00.000Z');
		});

		it('counts from today when the hour is still ahead', () => {
			// 15:00 has not come yet, so the weekly slot is six days on from today.
			const next = calculateNextScheduledRun(168, 15, 'Europe/Amsterdam');
			expect(next.toISOString()).toBe('2026-01-21T14:00:00.000Z');
		});
	});

	describe('timezone correctness', () => {
		it('PST (negative offset) preferred hour produces correct UTC instant', () => {
			// Pacific Time: 9 AM PST = 17:00 UTC. Now is Jan 15 04:00 PST.
			const next = calculateNextScheduledRun(24, 9, 'America/Los_Angeles');
			expect(next.toISOString()).toBe('2026-01-15T17:00:00.000Z');
		});

		it('JST (far positive offset) preferred hour produces correct UTC instant', () => {
			// Tokyo: now 21:00 JST. 9 AM JST = 0:00 UTC. 9 already passed today,
			// so next run is tomorrow JST (Jan 16, 9:00 JST = Jan 16, 0:00 UTC).
			const next = calculateNextScheduledRun(24, 9, 'Asia/Tokyo');
			expect(next.toISOString()).toBe('2026-01-16T00:00:00.000Z');
		});
	});

	describe('edge cases', () => {
		it('intervalHours <= 24 always uses minDaysFromNow=0', () => {
			// Should match 1h, 12h, 23h, 24h: all behave the same.
			for (const interval of [1, 12, 23, 24]) {
				const next = calculateNextScheduledRun(interval, 18, 'Europe/Amsterdam');
				expect(next.toISOString()).toBe('2026-01-15T17:00:00.000Z');
			}
		});

		it('returns a Date in the future (never the same instant as now)', () => {
			const next = calculateNextScheduledRun(24, 12, 'UTC');
			// 12:00 UTC today is exactly now — must roll to tomorrow
			expect(next.getTime()).toBeGreaterThan(NOW.getTime());
		});
	});
});

describe('desktopScraperRetryDelayMs', () => {
	/** Pin Math.random to a known value so the result is deterministic. */
	function withRandom<T>(value: number, fn: () => T): T {
		const spy = vi.spyOn(Math, 'random').mockReturnValue(value);
		try {
			return fn();
		} finally {
			spy.mockRestore();
		}
	}

	describe('exponential ceiling (before jitter)', () => {
		// With Math.random() = 1 the result equals floor(capped) which is the
		// exclusive upper bound, but since we use floor() it equals capped - 1
		// when capped is an integer. We test the ceiling behavior with a
		// value just below 1 (0.9999) so floor() rounds to capped - 1.
		it('attempt 1 ceiling is 5000ms (5s)', () => {
			// exp = 5000 * 2^0 = 5000
			expect(withRandom(0, () => desktopScraperRetryDelayMs(1))).toBe(0);
			// floor(0.9999 * 5000) = 4999
			expect(withRandom(0.9999, () => desktopScraperRetryDelayMs(1))).toBe(4999);
		});

		it('attempt 2 ceiling is 10000ms (10s)', () => {
			// exp = 5000 * 2^1 = 10000
			expect(withRandom(0.9999, () => desktopScraperRetryDelayMs(2))).toBe(9999);
		});

		it('attempt 3 ceiling is 20000ms (20s)', () => {
			// exp = 5000 * 2^2 = 20000
			expect(withRandom(0.9999, () => desktopScraperRetryDelayMs(3))).toBe(19998);
		});
	});

	describe('cap at DESKTOP_SCRAPER_MAX_DELAY_MS (60s)', () => {
		it('attempt 5 caps at 60s (otherwise would be 80s)', () => {
			// exp = 5000 * 2^4 = 80000 → capped at 60000
			expect(withRandom(0.9999, () => desktopScraperRetryDelayMs(5))).toBe(59994);
		});

		it('attempt 10 caps at 60s (otherwise would be ~2.5M ms)', () => {
			// Very large attempts must not overflow the delay
			expect(withRandom(0.9999, () => desktopScraperRetryDelayMs(10))).toBe(59994);
		});
	});

	describe('full jitter behavior', () => {
		it('Math.random() = 0 always yields 0ms (no immediate retry storm)', () => {
			for (const attempt of [1, 2, 3, 5, 10]) {
				expect(withRandom(0, () => desktopScraperRetryDelayMs(attempt))).toBe(0);
			}
		});

		it('Math.random() = 0.5 yields half the cap', () => {
			// attempt 1: cap 5000, half = 2500
			expect(withRandom(0.5, () => desktopScraperRetryDelayMs(1))).toBe(2500);
			// attempt 5 (capped at 60000): half = 30000
			expect(withRandom(0.5, () => desktopScraperRetryDelayMs(5))).toBe(30000);
		});
	});
});

describe('scheduledBudgetAction', () => {
	it('runs a task that is within the device budget', () => {
		expect(scheduledBudgetAction({ allowed: true })).toBe('run');
	});

	it('leaves a task due when the device ran moments ago', () => {
		expect(scheduledBudgetAction({ allowed: false, reason: 'device_spacing' })).toBe('wait');
	});

	it('moves a task to its next slot at a daily limit', () => {
		expect(scheduledBudgetAction({ allowed: false, reason: 'device_daily' })).toBe('defer');
		expect(scheduledBudgetAction({ allowed: false, reason: 'sharee_daily' })).toBe('defer');
		// A refusal with no reason is not asked again every minute.
		expect(scheduledBudgetAction({ allowed: false })).toBe('defer');
	});
});
