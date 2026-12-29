import { describe, expect, it } from 'vitest';
import { employedLines, freelanceLines, type CalculationLine } from './calculation';
import { normalizeEmployed, normalizeFreelance } from './settings';
import { employedYear, freelanceYear } from './take-home';

const line = <K extends string>(lines: CalculationLine<K>[], key: string) =>
	lines.find((l) => l.key === key)!;
const settingsOf = (lines: CalculationLine[]) =>
	lines.flatMap((l) => l.details.flatMap((d) => (d.input ? [d.input.setting] : [])));

describe('employedLines', () => {
	it('gives the take-home as gross pay less the lines marked minus', () => {
		const settings = normalizeEmployed({ amount: 5000, benefitsPerYear: 1200 });
		const lines = employedLines(settings);
		expect(lines.filter((l) => l.minus).map((l) => l.key)).toEqual(['tax']);
		expect(line(lines, 'gross').amount! - line(lines, 'tax').amount!).toBeCloseTo(
			employedYear(settings)!.takeHome
		);
	});

	it('opens gross pay into the salary and the holiday pay that make it up', () => {
		const gross = line(employedLines(normalizeEmployed({ amount: 5000, extraPayPct: 8 })), 'gross');
		expect(gross.label).toBe('Gross pay, 8% holiday pay included');
		expect(gross.details[0].before).toBe('€5,000 × 12 months');
		expect(gross.details[0].amount! + gross.details[1].amount!).toBeCloseTo(gross.amount!);
	});

	it('has no holiday pay to set for a yearly salary, which it is part of', () => {
		const lines = employedLines(normalizeEmployed({ amount: 60_000, period: 'year' }));
		expect(line(lines, 'gross').label).toBe('Gross pay');
		expect(settingsOf(lines)).toEqual(['taxPct', 'pensionPct', 'benefitsPerYear']);
	});

	it('keeps a setting of 0 on the page, or it could not be changed back', () => {
		const lines = employedLines(
			normalizeEmployed({
				amount: 5000,
				extraPayPct: 0,
				pensionPct: 0,
				benefitsPerYear: 0,
				taxPct: 0
			})
		);
		expect(settingsOf(lines)).toEqual(['extraPayPct', 'taxPct', 'pensionPct', 'benefitsPerYear']);
	});

	it('offers the settings without amounts while there is no ask', () => {
		const lines = employedLines(normalizeEmployed({}));
		expect(settingsOf(lines)).toHaveLength(4);
		expect(lines.every((l) => l.amount === null)).toBe(true);
		expect(line(lines, 'gross').details[0].before).toBe('Your salary × 12 months');
	});
});

describe('the tax lines', () => {
	it('say to use the average rate, since one percentage stands in for the brackets', () => {
		for (const lines of [
			employedLines(normalizeEmployed({ amount: 5000 })),
			freelanceLines(normalizeFreelance({ amount: 85 }))
		] as CalculationLine[][]) {
			const tax = line(lines, 'tax');
			expect(tax.details.at(-1)?.before).toMatch(/^Use your average rate/);
			expect(tax.details.at(-1)?.input).toBeUndefined();
		}
	});
});

describe('freelanceLines', () => {
	it.each([
		['hour', 82.5, 'Invoiced over 1,680 billed hours', '€82.50 ×', 'billableHours'],
		['day', 650, 'Invoiced over 210 billed days', '€650 × 210 days, from', 'billableHours'],
		['month', 11_000, 'Invoiced, 20 unpaid days off', '€11,000 × 11.08 months, after', 'unpaidDays']
	] as const)('adds up for a rate per %s', (unit, amount, label, before, setting) => {
		// Set after normalizing, which rounds: the page holds cents as typed.
		const settings = { ...normalizeFreelance({ unit }), amount };
		const lines = freelanceLines(settings);
		expect(lines[0].label).toBe(label);
		expect(lines[0].details[0].before).toBe(before);
		expect(settingsOf(lines)).toEqual([setting, 'costsPerYear', 'pensionPct', 'taxPct']);
		const sum = lines.reduce((total, l) => total + (l.minus ? -l.amount! : l.amount!), 0);
		expect(sum).toBeCloseTo(freelanceYear(settings)!.takeHome);
	});

	it('names the amount a percentage is taken of', () => {
		const lines = freelanceLines(
			normalizeFreelance({ amount: 100, billableHours: 1000, costsPerYear: 0, pensionPct: 10 })
		);
		expect(line(lines, 'pension').details[0].after).toContain('% of €100,000 profit');
		expect(line(lines, 'tax').details[0].after).toContain('% of the €90,000 left');
	});

	it('offers the settings without amounts while there is no ask', () => {
		const lines = freelanceLines(normalizeFreelance({}));
		expect(settingsOf(lines)).toHaveLength(4);
		expect(lines.every((l) => l.amount === null)).toBe(true);
	});
});
