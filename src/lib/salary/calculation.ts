/**
 * The steps behind an ask's take-home pay, for showing the sum in full. The
 * amounts come from `take-home.ts`; this only puts them in order and says how
 * each one is reached.
 */

import type { EmployedSettings, FreelanceSettings } from './settings';
import { employedYear, freelanceYear, unitsPerYear } from './take-home';

export type CalculationStep = {
	label: string;
	/** How the amount is reached, where the label alone does not say. */
	how?: string;
	amount: number;
	/** What the step does to the sum: adds, takes off, or states where it stands. */
	sign: '+' | '-' | '=';
};

/** A plain number: 1,680, or 11.08 where the decimals matter. */
const plain = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** An ask as typed, cents included: rounding a rate would make the sum look wrong. */
const ask = (amount: number, currency: string) =>
	new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency,
		minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
		maximumFractionDigits: 2
	}).format(amount);

export function employedSteps(s: EmployedSettings): CalculationStep[] {
	const year = employedYear(s);
	if (!year || s.amount == null) return [];

	const steps: CalculationStep[] = [];
	if (s.period === 'month') {
		const salary = s.amount * 12;
		steps.push({
			label: 'Salary',
			how: `${ask(s.amount, s.currency)} × 12 months`,
			amount: salary,
			sign: '='
		});
		if (s.extraPayPct > 0) {
			steps.push(
				{
					label: 'Holiday pay and extra months',
					how: `${plain(s.extraPayPct)}% of the salary`,
					amount: year.grossPay - salary,
					sign: '+'
				},
				{ label: 'Gross pay', amount: year.grossPay, sign: '=' }
			);
		}
	} else {
		steps.push({ label: 'Gross pay', amount: year.grossPay, sign: '=' });
	}
	steps.push(
		{ label: 'Tax', how: `${plain(s.taxPct)}% of gross pay`, amount: year.tax, sign: '-' },
		{ label: 'Take-home', amount: year.takeHome, sign: '=' },
		{
			label: 'Pension the employer pays',
			how: `${plain(s.pensionPct)}% of gross pay, on top of it`,
			amount: year.pension,
			sign: '+'
		}
	);
	if (year.benefits > 0) {
		steps.push({ label: 'Other benefits', amount: year.benefits, sign: '+' });
	}
	steps.push({ label: 'What you keep', amount: year.kept, sign: '=' });
	return steps;
}

const UNIT_WORDS = { hour: 'billed hours', day: 'billed days', month: 'paid months' } as const;

export function freelanceSteps(s: FreelanceSettings): CalculationStep[] {
	const year = freelanceYear(s);
	if (!year || s.amount == null) return [];

	return [
		{
			label: 'Invoiced',
			how: `${ask(s.amount, s.currency)} × ${plain(unitsPerYear(s, s.unit))} ${UNIT_WORDS[s.unit]}`,
			amount: year.revenue,
			sign: '='
		},
		{ label: 'Costs and insurance', amount: year.costs, sign: '-' },
		{ label: 'Profit', amount: year.revenue - year.costs, sign: '=' },
		{
			label: 'Pension you put aside',
			how: `${plain(s.pensionPct)}% of profit`,
			amount: year.pension,
			sign: '-'
		},
		{
			label: 'Tax',
			how: `${plain(s.taxPct)}% of profit after pension`,
			amount: year.tax,
			sign: '-'
		},
		{ label: 'Take-home', amount: year.takeHome, sign: '=' },
		{
			label: 'Pension you put aside',
			how: 'Added back, since it is still yours',
			amount: year.pension,
			sign: '+'
		},
		{ label: 'What you keep', amount: year.kept, sign: '=' }
	];
}
