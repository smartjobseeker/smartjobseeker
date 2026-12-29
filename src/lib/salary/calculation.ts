/**
 * The steps behind an ask's take-home pay, for showing the sum in full and
 * changing it in place. The amounts come from `take-home.ts`; this only puts
 * them in order, says how each one is reached, and names the setting it runs on.
 */

import type { EmployedSettings, FreelanceSettings } from './settings';
import { employedYear, freelanceYear, unitsPerYear } from './take-home';

/** The number a step runs on, for an input in the middle of its line. */
export type StepInput<K extends string> = {
	setting: K;
	value: number;
	/** What the number is in and of, right after the input: "% of gross pay". */
	unit: string;
	max?: number;
	step?: number;
};

export type CalculationStep<K extends string = string> = {
	label: string;
	/** How the amount is reached. Reads on into the input when there is one. */
	how?: string;
	input?: StepInput<K>;
	/** What the number covers, where that is not obvious. */
	hint?: string;
	/** Null until there is an ask to calculate with. */
	amount: number | null;
	/** What the step does to the sum: adds, takes off, or states where it stands. */
	sign: '+' | '-' | '=';
};

export type EmployedSetting = 'extraPayPct' | 'pensionPct' | 'benefitsPerYear' | 'taxPct';
export type FreelanceSetting =
	'billableHours' | 'unpaidDays' | 'costsPerYear' | 'pensionPct' | 'taxPct';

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

/** Without an ask the steps still show, so their settings can be changed, but no amounts. */
function withoutAmounts<K extends string>(steps: CalculationStep<K>[]): CalculationStep<K>[] {
	return steps.map((step) => ({ ...step, amount: null }));
}

export function employedSteps(s: EmployedSettings): CalculationStep<EmployedSetting>[] {
	const year = employedYear(s, s.amount ?? 0)!;
	const steps: CalculationStep<EmployedSetting>[] = [];

	if (s.period === 'month') {
		const salary = (s.amount ?? 0) * 12;
		steps.push(
			{
				label: 'Salary',
				how: `${s.amount == null ? 'Your salary' : ask(s.amount, s.currency)} × 12 months`,
				amount: salary,
				sign: '='
			},
			{
				label: 'Holiday pay and extra months',
				input: {
					setting: 'extraPayPct',
					value: s.extraPayPct,
					unit: '% of the salary',
					max: 100,
					step: 0.1
				},
				hint: '8 is Dutch holiday pay; a 13th month adds 8.3.',
				amount: year.grossPay - salary,
				sign: '+'
			}
		);
	}
	steps.push(
		{ label: 'Gross pay', amount: year.grossPay, sign: '=' },
		{
			label: 'Tax',
			input: { setting: 'taxPct', value: s.taxPct, unit: '% of gross pay', max: 100, step: 0.5 },
			hint: 'Income tax and employee contributions',
			amount: year.tax,
			sign: '-'
		},
		{ label: 'Take-home', amount: year.takeHome, sign: '=' },
		{
			label: 'Pension the employer pays',
			input: {
				setting: 'pensionPct',
				value: s.pensionPct,
				unit: '% of gross pay, on top of it',
				max: 100,
				step: 0.5
			},
			amount: year.pension,
			sign: '+'
		},
		{
			label: 'Other benefits',
			input: {
				setting: 'benefitsPerYear',
				value: s.benefitsPerYear,
				unit: `${s.currency} a year`,
				step: 100
			},
			hint: 'Lease car, allowances, bonus',
			amount: year.benefits,
			sign: '+'
		},
		{ label: 'What you keep', amount: year.kept, sign: '=' }
	);
	return s.amount == null ? withoutAmounts(steps) : steps;
}

/** The first line: the rate times what a year pays for, which each unit sets its own way. */
function invoiced(
	s: FreelanceSettings
): Pick<CalculationStep<FreelanceSetting>, 'how' | 'input' | 'hint'> {
	const rate = s.amount == null ? 'Your rate' : ask(s.amount, s.currency);
	const units = plain(unitsPerYear(s, s.unit));
	const billableHours = {
		setting: 'billableHours',
		value: s.billableHours,
		max: 8760,
		step: 10
	} as const;
	const hint = 'Leave, holidays, sick days and finding work come off; 1,680 hours is 210 days.';
	switch (s.unit) {
		case 'hour':
			return { how: `${rate} ×`, input: { ...billableHours, unit: 'billed hours' }, hint };
		case 'day':
			return {
				how: `${rate} × ${units} billed days, from`,
				input: { ...billableHours, unit: 'billed hours' },
				hint
			};
		case 'month':
			return {
				how: `${rate} × ${units} paid months, after`,
				input: { setting: 'unpaidDays', value: s.unpaidDays, unit: 'unpaid days off', max: 261 },
				hint: 'Working days the fee does not pay for: leave beyond what the contract pays.'
			};
	}
}

export function freelanceSteps(s: FreelanceSettings): CalculationStep<FreelanceSetting>[] {
	const year = freelanceYear(s, s.amount ?? 0)!;
	const steps: CalculationStep<FreelanceSetting>[] = [
		{ label: 'Invoiced', ...invoiced(s), amount: year.revenue, sign: '=' },
		{
			label: 'Costs and insurance',
			input: {
				setting: 'costsPerYear',
				value: s.costsPerYear,
				unit: `${s.currency} a year`,
				step: 100
			},
			hint: 'Disability cover, an accountant, equipment',
			amount: year.costs,
			sign: '-'
		},
		{ label: 'Profit', amount: year.revenue - year.costs, sign: '=' },
		{
			label: 'Pension you put aside',
			input: {
				setting: 'pensionPct',
				value: s.pensionPct,
				unit: '% of profit',
				max: 100,
				step: 0.5
			},
			amount: year.pension,
			sign: '-'
		},
		{
			label: 'Tax',
			input: {
				setting: 'taxPct',
				value: s.taxPct,
				unit: '% of profit after pension',
				max: 100,
				step: 0.5
			},
			hint: 'Income tax and contributions',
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
	return s.amount == null ? withoutAmounts(steps) : steps;
}
