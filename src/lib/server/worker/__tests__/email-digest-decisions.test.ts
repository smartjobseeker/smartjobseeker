import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type DigestProfile,
	digestRecipients,
	digestSinceCutoff,
	digestTimezone,
	shouldSendDigestNow
} from '../email-digest-decisions.ts';

const NOW = new Date('2026-01-15T12:00:00Z');

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

/** Build a DigestProfile with sensible defaults for terse test cases. */
function profile(overrides: Partial<DigestProfile> = {}): DigestProfile {
	return {
		email_digest_frequency_days: 7,
		email_digest_last_sent_at: null,
		email_digest_preferred_hour: 9,
		location_timezone: null,
		browser_timezone: null,
		...overrides
	};
}

describe('digestTimezone', () => {
	it('user account timezone wins over profile + browser', () => {
		expect(
			digestTimezone(
				{ location_timezone: 'Europe/Amsterdam', browser_timezone: 'Asia/Tokyo' },
				'America/Los_Angeles'
			)
		).toBe('America/Los_Angeles');
	});

	it('profile location wins over browser-detected when no user setting', () => {
		expect(
			digestTimezone(
				{ location_timezone: 'Europe/Amsterdam', browser_timezone: 'Asia/Tokyo' },
				null
			)
		).toBe('Europe/Amsterdam');
	});

	it('falls back to browser timezone when profile location is unset', () => {
		expect(digestTimezone({ location_timezone: null, browser_timezone: 'Asia/Tokyo' }, null)).toBe(
			'Asia/Tokyo'
		);
	});

	it('returns null when no timezone is available anywhere', () => {
		expect(digestTimezone({ location_timezone: null, browser_timezone: null }, null)).toBe(null);
	});

	it('treats undefined and null userTimezone the same', () => {
		expect(digestTimezone({ location_timezone: 'UTC', browser_timezone: null }, undefined)).toBe(
			'UTC'
		);
	});
});

describe('shouldSendDigestNow', () => {
	describe('preferred-hour gate', () => {
		it("blocks sending before the preferred hour in user's timezone", () => {
			// Now is 13:00 in Amsterdam; preferred 14:00 → too early
			expect(
				shouldSendDigestNow(profile({ email_digest_preferred_hour: 14 }), 'Europe/Amsterdam')
			).toBe(false);
		});

		it('allows sending at or after the preferred hour', () => {
			// Now is 13:00 in Amsterdam; preferred 12:00 → OK
			expect(
				shouldSendDigestNow(profile({ email_digest_preferred_hour: 12 }), 'Europe/Amsterdam')
			).toBe(true);
		});

		it('uses default preferred hour 9 when unset', () => {
			// Now 13:00 in Amsterdam, default 9 → past 9, OK
			expect(
				shouldSendDigestNow(profile({ email_digest_preferred_hour: null }), 'Europe/Amsterdam')
			).toBe(true);
		});
	});

	describe('frequency gate', () => {
		it('blocks if last digest was within frequency window', () => {
			// Last sent 2 days ago, frequency 7 days → still 5 days to wait
			const lastSent = new Date(NOW.getTime() - 2 * 86400_000);
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 9,
						email_digest_frequency_days: 7,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(false);
		});

		it('allows when frequency window has elapsed (exact boundary)', () => {
			// Last sent exactly 7 days ago → due now
			const lastSent = new Date(NOW.getTime() - 7 * 86400_000);
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 9,
						email_digest_frequency_days: 7,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(true);
		});

		it('sends on first-ever digest (no last_sent_at) once preferred hour is met', () => {
			expect(
				shouldSendDigestNow(profile({ email_digest_last_sent_at: null }), 'Europe/Amsterdam')
			).toBe(true);
		});
	});

	describe('both gates must pass', () => {
		it('frequency met but preferred hour not yet → still blocked', () => {
			const lastSent = new Date(NOW.getTime() - 30 * 86400_000);
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 22, // not yet 22:00 anywhere relevant
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam' // 13:00 — not yet 22:00
				)
			).toBe(false);
		});
	});

	// Period semantics: each calendar day at preferredHour begins a new
	// "period" in the user's timezone. The digest fires on the first poll
	// inside a period whose index is ≥ frequency_days after the last send's
	// period. This means a late send doesn't lock the cadence to that hour —
	// the next eligible period still starts at preferredHour the next day.
	describe('period-based frequency gate', () => {
		it('daily: late send yesterday → fires today at preferred hour', () => {
			// Last sent at 23:00 Amsterdam on 2026-01-14 (22:00 UTC) — period = day 14.
			// Now is 13:00 Amsterdam on 2026-01-15 — period = day 15. Diff = 1 ≥ 1.
			const lastSent = new Date('2026-01-14T22:00:00Z');
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 13,
						email_digest_frequency_days: 1,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(true);
		});

		it('daily: send earlier today blocks a second send the same day', () => {
			// Last sent at 13:00 Amsterdam today — same period as now. Diff = 0 < 1.
			const lastSent = new Date('2026-01-15T12:00:00Z');
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 13,
						email_digest_frequency_days: 1,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(false);
		});

		it("weekly: late send 7 days ago → fires at today's preferred hour", () => {
			// Last sent 23:00 Amsterdam on 2026-01-08 — period = day 8.
			// Now 13:00 Amsterdam on 2026-01-15 — period = day 15. Diff = 7 ≥ 7.
			const lastSent = new Date('2026-01-08T22:00:00Z');
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 13,
						email_digest_frequency_days: 7,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(true);
		});

		it('weekly: only 6 calendar days elapsed → still blocked', () => {
			// Last sent 13:00 Amsterdam on 2026-01-09 — period = day 9.
			// Now period = day 15. Diff = 6 < 7.
			const lastSent = new Date('2026-01-09T12:00:00Z');
			expect(
				shouldSendDigestNow(
					profile({
						email_digest_preferred_hour: 13,
						email_digest_frequency_days: 7,
						email_digest_last_sent_at: lastSent
					}),
					'Europe/Amsterdam'
				)
			).toBe(false);
		});
	});

	describe('null timezone falls back to UTC', () => {
		it('uses UTC hour when timezone is null', () => {
			// UTC hour at NOW is 12. Preferred 11 → OK; preferred 13 → blocked.
			expect(shouldSendDigestNow(profile({ email_digest_preferred_hour: 11 }), null)).toBe(true);
			expect(shouldSendDigestNow(profile({ email_digest_preferred_hour: 13 }), null)).toBe(false);
		});
	});
});

describe('digestRecipients', () => {
	it("sends to the account's address", () => {
		expect(digestRecipients('u@x.com')).toEqual(['u@x.com']);
	});

	it('sends to nobody when the account has no address', () => {
		expect(digestRecipients(null)).toEqual([]);
		expect(digestRecipients(undefined)).toEqual([]);
		expect(digestRecipients('')).toEqual([]);
	});
});

describe('digestSinceCutoff', () => {
	it('returns last_sent_at when present', () => {
		const lastSent = new Date('2026-01-10T12:00:00Z');
		expect(
			digestSinceCutoff({
				email_digest_last_sent_at: lastSent,
				email_digest_frequency_days: 7
			})
		).toBe(lastSent);
	});

	it('for first-ever digest, returns NOW − frequency_days', () => {
		// first send, frequency 7 days → cutoff is 7 days before NOW
		const result = digestSinceCutoff({
			email_digest_last_sent_at: null,
			email_digest_frequency_days: 7
		});
		const expected = new Date(NOW.getTime() - 7 * 86400_000);
		expect(result.getTime()).toBe(expected.getTime());
	});

	it('uses default frequency 7 days when unset', () => {
		const result = digestSinceCutoff({
			email_digest_last_sent_at: null,
			email_digest_frequency_days: null
		});
		const expected = new Date(NOW.getTime() - 7 * 86400_000);
		expect(result.getTime()).toBe(expected.getTime());
	});
});
