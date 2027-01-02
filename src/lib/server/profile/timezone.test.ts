import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ profile: undefined as object | undefined }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		select: () => ({
			from: () => ({
				leftJoin: () => ({ where: async () => (state.profile ? [state.profile] : []) })
			})
		})
	}
}));

import { pickTimezone, profileToday } from './timezone.ts';

const on = (account: string | null, location: string | null, browser: string | null) => {
	state.profile = {
		location_timezone: location,
		browser_timezone: browser,
		account
	};
	return profileToday(1);
};

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-31T23:30:00Z') }));
afterEach(() => void vi.useRealTimers());

it('takes the day it is where they are, ahead of UTC or behind it', async () => {
	expect(await on('Europe/Amsterdam', null, null)).toBe('2027-01-01');
	vi.setSystemTime(new Date('2027-01-01T02:00:00Z'));
	expect(await on('America/New_York', null, null)).toBe('2026-12-31');
});

it('takes the UTC day when it knows no timezone of theirs', async () => {
	expect(await on(null, null, null)).toBe('2026-12-31');
	state.profile = undefined;
	expect(await profileToday(1)).toBe('2026-12-31');
});

it('passes over what is not a timezone', () => {
	const profile = { location_timezone: 'Dutch time', browser_timezone: 'Europe/Amsterdam' };
	expect(pickTimezone(null, profile)).toBe('Europe/Amsterdam');
	expect(pickTimezone('Asia/Tokyo', profile)).toBe('Asia/Tokyo');
});
