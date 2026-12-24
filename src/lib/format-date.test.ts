import { describe, expect, it } from 'vitest';
import { formatDateTimeCompact } from './format-date.ts';

describe('formatDateTimeCompact', () => {
	const now = new Date('2026-12-24T12:00:00Z');
	const at = (iso: string, timezone = 'UTC') =>
		formatDateTimeCompact(iso, '24h', { timezone, now });

	it('leaves the year out in the current year', () => {
		expect(at('2026-01-05T15:42:00Z')).toBe('Jan 5, 15:42');
	});

	it('shows the year of an earlier one', () => {
		expect(at('2025-01-05T15:42:00Z')).toBe('Jan 5, 2025, 15:42');
	});

	it("decides which year it is in the reader's timezone", () => {
		// Still 2025 in UTC, already 2026 in Amsterdam.
		expect(at('2025-12-31T23:30:00Z')).toBe('Dec 31, 2025, 23:30');
		expect(at('2025-12-31T23:30:00Z', 'Europe/Amsterdam')).toBe('Jan 1, 00:30');
	});

	it('follows the 12-hour clock', () => {
		const text = formatDateTimeCompact('2026-01-05T15:42:00Z', '12h', { timezone: 'UTC', now });
		// Some ICU versions put a narrow no-break space before PM.
		expect(text.replace(/\s/g, ' ')).toBe('Jan 5, 3:42 PM');
	});

	it('gives the fallback without a date', () => {
		expect(formatDateTimeCompact(null, '24h', { fallback: '' })).toBe('');
	});
});
