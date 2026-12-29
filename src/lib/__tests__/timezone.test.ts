import { describe, expect, it } from 'vitest';
import { TIMEZONE_OPTIONS, unlistedTimezone } from '../timezone';

describe('unlistedTimezone', () => {
	it('returns a saved zone the list lacks, so the select can show it', () => {
		expect(unlistedTimezone('UTC')).toBe('UTC');
		expect(unlistedTimezone('Europe/Kyiv')).toBe('Europe/Kyiv');
	});

	it('returns null for a zone the list has, and for none', () => {
		expect(unlistedTimezone(TIMEZONE_OPTIONS[0].zones[0])).toBeNull();
		expect(unlistedTimezone('')).toBeNull();
		expect(unlistedTimezone(null)).toBeNull();
	});
});
