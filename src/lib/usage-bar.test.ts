import { describe, expect, it } from 'vitest';
import { enoughForWords, extraUsageEuros, usageBar } from './usage-bar';

const plan = { used: 300, allowance: 1000, extra: 0, extraFull: 0 };

describe('usageBar', () => {
	it('drains with the plan while the plan lasts, whatever was bought', () => {
		expect(usageBar(plan)).toMatchObject({ onExtra: false, leftPct: 70, width: 70 });
		expect(usageBar({ ...plan, extra: 2500, extraFull: 2500 })).toMatchObject({
			onExtra: false,
			width: 70
		});
	});

	it('shows the extra usage once the plan is used up, full after a purchase', () => {
		const bought = { ...plan, used: 1000, extra: 2500, extraFull: 2500 };
		expect(usageBar(bought)).toMatchObject({ onExtra: true, leftPct: 0, width: 100 });
		expect(usageBar({ ...bought, extra: 1000 })).toMatchObject({ onExtra: true, width: 40 });
	});

	it('counts a plan that rounds to nothing left as used up', () => {
		const bar = usageBar({ used: 14_991, allowance: 15_000, extra: 5000, extraFull: 5000 });
		expect(bar.onExtra).toBe(true);
	});

	it('stays on the plan, empty, when nothing was bought', () => {
		expect(usageBar({ ...plan, used: 1200 })).toMatchObject({ onExtra: false, width: 0 });
	});

	it('warns when little is left, of the plan or of the extra usage', () => {
		const extra = (left: number) =>
			usageBar({ used: 1000, allowance: 1000, extra: left, extraFull: 1000 }).color;
		expect(extra(1000)).toBe('bg-[var(--dash-primary)]');
		expect(extra(250)).toBe('bg-amber-500');
		expect(extra(100)).toBe('bg-red-500');
		expect(usageBar({ ...plan, used: 750 }).color).toBe('bg-amber-500');
	});

	it('keeps a sliver for the last cent', () => {
		const bar = usageBar({ used: 1000, allowance: 1000, extra: 1, extraFull: 5000 });
		expect(bar.width).toBe(1);
	});
});

it('names credits as euros', () => {
	expect(extraUsageEuros(2500, 100)).toBe('€25.00');
	expect(extraUsageEuros(7, 100)).toBe('€0.07');
});

it('says what is left in jobs and letters', () => {
	expect(enoughForWords({ jobs: 1200, letters: 240 })).toBe('about 1,200 more jobs or 240 letters');
	expect(enoughForWords({ jobs: 5, letters: 1 })).toBe('about 5 more jobs or 1 letter');
	expect(enoughForWords({ jobs: 1, letters: 0 })).toBe('about 1 more job');
	expect(enoughForWords({ jobs: 0, letters: 0 })).toBeNull();
});
