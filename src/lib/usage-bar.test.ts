import { describe, expect, it } from 'vitest';
import { extraUsageEuros, usageBar } from './usage-bar';

const plan = { used: 300, allowance: 1000, extra: 0, extraFull: 0 };

describe('usageBar', () => {
	it('fills up with the plan while the plan lasts, whatever was bought', () => {
		expect(usageBar(plan)).toMatchObject({ onExtra: false, usedPct: 30, width: 30 });
		expect(usageBar({ ...plan, extra: 2500, extraFull: 2500 })).toMatchObject({
			onExtra: false,
			width: 30
		});
	});

	it('shows the extra usage once the plan is used up, full after a purchase', () => {
		const bought = { ...plan, used: 1000, extra: 2500, extraFull: 2500 };
		expect(usageBar(bought)).toMatchObject({ onExtra: true, usedPct: 100, width: 100 });
		expect(usageBar({ ...bought, extra: 1000 })).toMatchObject({ onExtra: true, width: 40 });
	});

	it('counts a plan that rounds to all used as used up', () => {
		const bar = usageBar({ used: 14_991, allowance: 15_000, extra: 5000, extraFull: 5000 });
		expect(bar.onExtra).toBe(true);
	});

	it('stays on the plan, full, when nothing was bought', () => {
		expect(usageBar({ ...plan, used: 1200 })).toMatchObject({
			onExtra: false,
			usedPct: 100,
			width: 100,
			color: 'bg-red-500'
		});
	});

	it('warns by what is spent: the plan filling up, or extra usage running out', () => {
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
