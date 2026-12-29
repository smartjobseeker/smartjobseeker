import { describe, expect, it } from 'vitest';
import { employedSteps, freelanceSteps, type CalculationStep } from './calculation';
import { normalizeEmployed, normalizeFreelance } from './settings';
import { employedYear, freelanceYear } from './take-home';

/** Does the sum by the signs, and checks every "=" line against it. */
function expectAddsUp(steps: CalculationStep[]) {
	let running = steps[0].amount!;
	for (const step of steps.slice(1)) {
		if (step.sign === '+') running += step.amount!;
		else if (step.sign === '-') running -= step.amount!;
		else expect(step.amount, step.label).toBeCloseTo(running);
	}
}

const labels = (steps: CalculationStep[]) => steps.map((s) => `${s.sign} ${s.label}`);
const inputs = (steps: CalculationStep[]) =>
	steps.flatMap((s) => (s.input ? [s.input.setting] : []));

describe('employedSteps', () => {
	it('takes tax off gross pay, and adds the pension after take-home', () => {
		const settings = normalizeEmployed({ amount: 5000, benefitsPerYear: 1200 });
		const steps = employedSteps(settings);
		expect(labels(steps)).toEqual([
			'= Salary',
			'+ Holiday pay and extra months',
			'= Gross pay',
			'- Tax',
			'= Take-home',
			'+ Pension the employer pays',
			'+ Other benefits',
			'= What you keep'
		]);
		expect(steps[0].how).toBe('€5,000 × 12 months');
		expectAddsUp(steps);
		expect(steps.at(-1)!.amount).toBe(employedYear(settings)!.kept);
	});

	it('starts a yearly salary at gross pay, which holiday pay is part of', () => {
		const steps = employedSteps(normalizeEmployed({ amount: 60_000, period: 'year' }));
		expect(steps[0].label).toBe('Gross pay');
		expect(inputs(steps)).toEqual(['taxPct', 'pensionPct', 'benefitsPerYear']);
		expectAddsUp(steps);
	});

	it('keeps a line whose setting is 0, or it could not be changed back', () => {
		const steps = employedSteps(
			normalizeEmployed({
				amount: 5000,
				extraPayPct: 0,
				pensionPct: 0,
				benefitsPerYear: 0,
				taxPct: 0
			})
		);
		expect(inputs(steps)).toEqual(['extraPayPct', 'taxPct', 'pensionPct', 'benefitsPerYear']);
	});

	it('offers the settings without amounts while there is no ask', () => {
		const steps = employedSteps(normalizeEmployed({}));
		expect(inputs(steps)).toHaveLength(4);
		expect(steps.every((s) => s.amount === null)).toBe(true);
		expect(steps[0].how).toBe('Your salary × 12 months');
	});
});

describe('freelanceSteps', () => {
	it.each([
		['hour', 82.5, '€82.50 ×', 'billableHours'],
		['day', 650, '€650 × 210 billed days, from', 'billableHours'],
		['month', 11_000, '€11,000 × 11.08 paid months, after', 'unpaidDays']
	] as const)('adds up for a rate per %s', (unit, amount, how, setting) => {
		// Set after normalizing, which rounds: the page holds cents as typed.
		const settings = { ...normalizeFreelance({ unit }), amount };
		const steps = freelanceSteps(settings);
		expect(steps[0].how).toBe(how);
		expect(inputs(steps)).toEqual([setting, 'costsPerYear', 'pensionPct', 'taxPct']);
		expectAddsUp(steps);
		expect(steps.at(-1)!.amount).toBe(freelanceYear(settings)!.kept);
	});

	it('offers the settings without amounts while there is no ask', () => {
		const steps = freelanceSteps(normalizeFreelance({}));
		expect(inputs(steps)).toHaveLength(4);
		expect(steps.every((s) => s.amount === null)).toBe(true);
	});
});
