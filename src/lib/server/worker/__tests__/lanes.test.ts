import { describe, expect, it } from 'vitest';
import { laneCount } from '../lanes.js';

describe('laneCount', () => {
	it('is one lane unless a setting says otherwise', () => {
		expect(laneCount(undefined)).toBe(1);
		expect(laneCount('')).toBe(1);
		expect(laneCount('three')).toBe(1);
		expect(laneCount('0')).toBe(1);
		expect(laneCount('-2')).toBe(1);
	});

	it('takes a whole number and caps it', () => {
		expect(laneCount('3')).toBe(3);
		expect(laneCount('100')).toBe(8);
		expect(laneCount('100', 1, 4)).toBe(4);
	});
});
