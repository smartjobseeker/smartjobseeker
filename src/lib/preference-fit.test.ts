import { describe, expect, it } from 'vitest';
import {
	combinePreferences,
	inReadingOrder,
	payPart,
	sameParts,
	UNKNOWN_FIT,
	type PreferencePart
} from './preference-fit';

const part = (key: PreferencePart['key'], fit: number | null): PreferencePart => ({
	key,
	fit,
	note: null
});

describe('payPart', () => {
	it('fits at the ask and inside the tolerance, and says how close it is', () => {
		expect(payPart(1.4, 10)).toEqual({ key: 'pay', fit: 1, note: null });
		expect(payPart(0.92, 10)).toEqual({ key: 'pay', fit: 1, note: 'Pays 92% of your ask' });
		expect(payPart(0.92, 0).fit).toBeLessThan(1);
	});

	it('costs more than the shortfall itself, down to a floor', () => {
		const fit = (ratio: number) => payPart(ratio, 10).fit!;
		expect(fit(0.7)).toBeLessThan(0.7);
		expect(fit(0.5)).toBeLessThan(fit(0.7));
		expect(fit(0.29)).toBe(0.15);
		expect(fit(0.01)).toBe(0.15);
	});

	it('is unknown without a ratio', () => {
		expect(payPart(null, 10).fit).toBeNull();
	});
});

describe('combinePreferences', () => {
	it('multiplies, so one bad misfit is not averaged away', () => {
		expect(combinePreferences([part('pay', 0.15), part('location', 1), part('level', 1)])).toBe(15);
		expect(combinePreferences([part('pay', 0.5), part('location', 0.5)])).toBe(25);
	});

	it('puts a stated fit above silence, and silence above a misfit', () => {
		const stated = combinePreferences([part('pay', 1), part('location', 1)])!;
		const silent = combinePreferences([part('pay', null), part('location', 1)])!;
		const misfit = combinePreferences([part('pay', 0.53), part('location', 1)])!;
		expect(stated).toBe(100);
		expect(silent).toBe(UNKNOWN_FIT.pay * 100);
		expect(silent).toBeGreaterThan(misfit);
	});

	it('counts a posting that states nothing, and nobody without preferences', () => {
		expect(combinePreferences([part('pay', null), part('location', null)])).toBeLessThan(100);
		expect(combinePreferences([])).toBeNull();
	});

	it('never empties a score', () => {
		expect(combinePreferences([part('pay', 0.15), part('location', 0.2), part('level', 0.4)])).toBe(
			10
		);
	});
});

it('reads what fits first, then what does not, then what is missing', () => {
	const parts = [part('pay', null), part('location', 0.5), part('work_mode', 1), part('level', 1)];
	expect(inReadingOrder(parts).map((p) => p.key)).toEqual([
		'work_mode',
		'level',
		'location',
		'pay'
	]);
	expect(parts[0].key).toBe('pay');
});

it('compares stored parts by value, whatever order jsonb gives the keys', () => {
	const stored = [{ note: null, key: 'pay', fit: 1 }] as PreferencePart[];
	expect(sameParts(stored, [part('pay', 1)])).toBe(true);
	expect(sameParts(stored, [part('pay', 0.9)])).toBe(false);
	expect(sameParts(null, [])).toBe(false);
});
