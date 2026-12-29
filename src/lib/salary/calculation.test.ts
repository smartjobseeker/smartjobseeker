import { describe, expect, it } from 'vitest';
import { employedSteps, freelanceSteps, type CalculationStep } from './calculation';
import { normalizeEmployed, normalizeFreelance } from './settings';
import { employedYear, freelanceYear } from './take-home';

/** Does the sum by the signs, and checks every "=" line against it. */
function expectAddsUp(steps: CalculationStep[]) {
	let running = steps[0].amount;
	for (const step of steps.slice(1)) {
		if (step.sign === '+') running += step.amount;
		else if (step.sign === '-') running -= step.amount;
		else expect(step.amount, step.label).toBeCloseTo(running);
	}
}

const labels = (steps: CalculationStep[]) => steps.map((s) => `${s.sign} ${s.label}`);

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

	it('starts a yearly salary at gross pay, and leaves out benefits there are none of', () => {
		const steps = employedSteps(normalizeEmployed({ amount: 60_000, period: 'year' }));
		expect(labels(steps)).toEqual([
			'= Gross pay',
			'- Tax',
			'= Take-home',
			'+ Pension the employer pays',
			'= What you keep'
		]);
		expectAddsUp(steps);
	});

	it('has no steps without an ask', () => {
		expect(employedSteps(normalizeEmployed({}))).toEqual([]);
	});
});

describe('freelanceSteps', () => {
	it.each([
		['hour', 82.5, '€82.50 × 1,680 billed hours'],
		['day', 650, '€650 × 210 billed days'],
		['month', 11_000, '€11,000 × 11.08 paid months']
	] as const)('adds up for a rate per %s', (unit, amount, how) => {
		// Set after normalizing, which rounds: the page holds cents as typed.
		const settings = { ...normalizeFreelance({ unit }), amount };
		const steps = freelanceSteps(settings);
		expect(steps[0].how).toBe(how);
		expectAddsUp(steps);
		expect(steps.at(-1)!.amount).toBe(freelanceYear(settings)!.kept);
	});

	it('has no steps without an ask', () => {
		expect(freelanceSteps(normalizeFreelance({}))).toEqual([]);
	});
});
