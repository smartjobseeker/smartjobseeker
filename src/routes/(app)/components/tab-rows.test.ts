import { describe, expect, it } from 'vitest';
import { splitEvenly } from './tab-rows';

describe('splitEvenly', () => {
	it('keeps tabs that fit on one row', () => {
		expect(splitEvenly([90, 120, 110], 400, 4)).toEqual([[0, 1, 2]]);
	});

	it('splits five tabs three and two rather than four and one', () => {
		// A greedy wrap would also give 3 + 2 here; the point is the row count.
		expect(splitEvenly([90, 120, 110, 95, 140], 366, 4)).toEqual([
			[0, 1, 2],
			[3, 4]
		]);
	});

	it('balances where a greedy wrap would leave one tab alone', () => {
		// Greedy: 90 + 110 + 95 fits, leaving the widest tab on a row of its own.
		expect(splitEvenly([90, 110, 95, 140], 366, 4)).toEqual([
			[0, 1],
			[2, 3]
		]);
	});

	it('gives a tab wider than the bar a row of its own', () => {
		expect(splitEvenly([500, 80], 300, 4)).toEqual([[0], [1]]);
	});

	it('returns nothing for no tabs', () => {
		expect(splitEvenly([], 300, 4)).toEqual([]);
	});
});
