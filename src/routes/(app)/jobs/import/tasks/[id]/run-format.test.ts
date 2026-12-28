import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runToFeature, timeUntil } from './run-format';

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-01-05T08:00:00Z') }));
afterEach(() => vi.useRealTimers());

it('says how long until a run', () => {
	expect(timeUntil('2026-01-05T07:59:00Z')).toBe('due now');
	expect(timeUntil('2026-01-05T08:12:00Z')).toBe('in 12m');
	expect(timeUntil('2026-01-05T13:20:00Z')).toBe('in 5h 20m');
	expect(timeUntil('2026-01-07T11:00:00Z')).toBe('in 2d 3h');
});

it('moves the status card to a run that starts elsewhere, and keeps it after', () => {
	const done = { id: 1, status: 'success' };
	expect(runToFeature([], null)).toBeNull();
	expect(runToFeature([done], null)).toBe(1);
	expect(runToFeature([{ id: 2, status: 'running' }, done], 1)).toBe(2);
	expect(runToFeature([{ id: 2, status: 'error' }, done], 2)).toBe(2);
	// Started here a moment ago, and not in the list yet.
	expect(runToFeature([done], 3)).toBe(3);
});
