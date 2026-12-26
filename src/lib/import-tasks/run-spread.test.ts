import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextSlotAtHour } from '#lib/server/utils/zoned-hour.ts';
import { spreadRunSlot } from './run-spread';

const slot = new Date('2026-01-16T08:00:00Z');

afterEach(() => void vi.restoreAllMocks());

describe('spreadRunSlot', () => {
	it.each([
		[0, '2026-01-16T08:00:00.000Z'],
		[0.5, '2026-01-16T08:22:30.000Z'],
		[0.999999, '2026-01-16T08:44:59.997Z']
	])('starts a browser import after its hour, for a draw of %d', (draw, expected) => {
		vi.spyOn(Math, 'random').mockReturnValue(draw);
		expect(spreadRunSlot(slot, 'browser').toISOString()).toBe(expected);
		// A task whose site has no mode is a browser import too.
		expect(spreadRunSlot(slot, null).toISOString()).toBe(expected);
	});

	it('leaves a feed import on the hour', () => {
		vi.spyOn(Math, 'random').mockReturnValue(0.5);
		expect(spreadRunSlot(slot, 'feed')).toEqual(slot);
	});

	it.each([0, 9, 23])('never brings a second run on the same day, at hour %d', (hour) => {
		const zone = 'Europe/Amsterdam';
		const day = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: zone });
		const first = nextSlotAtHour(hour, zone, 0, new Date('2026-01-15T12:00:00Z'));
		for (const draw of [0, 0.5, 0.999999]) {
			vi.spyOn(Math, 'random').mockReturnValue(draw);
			const run = spreadRunSlot(first, 'browser');
			expect(day(run)).toBe(day(first));
			const next = nextSlotAtHour(hour, zone, 0, run);
			expect(next.getTime() - first.getTime()).toBe(24 * 3_600_000);
		}
	});
});
