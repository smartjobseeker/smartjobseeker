/**
 * The lines behind an ask's take-home pay. Each opens to how its amount is
 * reached, with the setting it runs on as an input in that sentence. The
 * amounts come from `take-home.ts`; this only puts them into words.
 */

import { formatCurrency } from './conversion';
import type { EmployedSettings, FreelanceSettings } from './settings';
import { employedYear, freelanceYear, unitsPerYear } from './take-home';

/** The number a line runs on, for an input in the middle of its sentence. */
export type CalculationInput<K extends string> = {
	setting: K;
	/** What the input is called, for a screen reader. */
	name: string;
	value: number;
	max?: number;
	step?: number;
};

/** One sentence: `before`, the input, `after`. */
export type CalculationDetail<K extends string = string> = {
	before?: string;
	input?: CalculationInput<K>;
	after?: string;
	/** What this part comes to, where the line adds up more than one. */
	amount?: number | null;
};

export type CalculationLine<K extends string = string> = {
	/** Stays the same while the label follows the settings. */
	key: string;
	label: string;
	/** Null until there is an ask to calculate with. */
	amount: number | null;
	/** Comes off the take-home pay. */
	minus?: boolean;
	details: CalculationDetail<K>[];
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

/**
 * Real tax rises in brackets and the page takes one percentage, so it has to be
 * the average: someone who types their top bracket sees far too little left.
 */
const averageRate = (of: string) =>
	`Use your average rate, the tax you pay in a year as a share of your ${of}, not your top bracket.`;

export function employedLines(s: EmployedSettings): CalculationLine<EmployedSetting>[] {
	const year = employedYear(s);
	const monthly = s.period === 'month';
	const salary = s.amount == null ? null : s.amount * 12;
	const gross = year ? `${formatCurrency(year.grossPay, s.currency)} gross pay` : 'gross pay';

	return [
		{
			key: 'gross',
			label:
				monthly && s.extraPayPct > 0
					? `Gross pay, ${plain(s.extraPayPct)}% holiday pay included`
					: 'Gross pay',
			amount: year?.grossPay ?? null,
			details: monthly
				? [
						{
							before: `${s.amount == null ? 'Your salary' : ask(s.amount, s.currency)} × 12 months`,
							amount: salary
						},
						{
							input: {
								setting: 'extraPayPct',
								name: 'Holiday pay and extra months, %',
								value: s.extraPayPct,
								max: 100,
								step: 0.1
							},
							after: '% holiday pay and extra months',
							amount: year && salary != null ? year.grossPay - salary : null
						}
					]
				: [{ before: 'The salary you ask, holiday pay and extra months included' }]
		},
		{
			key: 'tax',
			label: `Tax, ${plain(s.taxPct)}%`,
			amount: year?.tax ?? null,
			minus: true,
			details: [
				{
					input: { setting: 'taxPct', name: 'Tax, %', value: s.taxPct, max: 100, step: 0.5 },
					after: `% of ${gross}: income tax and employee contributions`
				},
				{ before: averageRate('gross pay') }
			]
		},
		{
			key: 'pension',
			label: `Pension on top, ${plain(s.pensionPct)}%, paid by the employer`,
			amount: year?.pension ?? null,
			details: [
				{
					input: {
						setting: 'pensionPct',
						name: 'Pension the employer pays, %',
						value: s.pensionPct,
						max: 100,
						step: 0.5
					},
					after: `% of ${gross}. Not in the take-home, but counted when an application's Salary tab compares it with freelancing.`
				}
			]
		},
		{
			key: 'benefits',
			label: 'Other benefits on top',
			amount: year?.benefits ?? null,
			details: [
				{
					input: {
						setting: 'benefitsPerYear',
						name: `Other benefits, ${s.currency} a year`,
						value: s.benefitsPerYear,
						step: 100
					},
					after: `${s.currency} a year: lease car, allowances, bonus. Counted like the pension.`
				}
			]
		}
	];
}

/** What a year pays for, which each unit sets its own way. */
function invoiced(
	s: FreelanceSettings
): Pick<CalculationLine<FreelanceSetting>, 'label' | 'details'> {
	const rate = s.amount == null ? 'Your rate' : ask(s.amount, s.currency);
	const units = plain(unitsPerYear(s, s.unit));
	if (s.unit === 'month') {
		return {
			label: `Invoiced, ${plain(s.unpaidDays)} unpaid days off`,
			details: [
				{
					before: `${rate} × ${units} months, after`,
					input: { setting: 'unpaidDays', name: 'Unpaid days off', value: s.unpaidDays, max: 261 },
					after: 'unpaid days off: leave beyond what the contract pays'
				}
			]
		};
	}
	const daily = s.unit === 'day';
	return {
		label: `Invoiced over ${units} billed ${daily ? 'days' : 'hours'}`,
		details: [
			{
				before: daily ? `${rate} × ${units} days, from` : `${rate} ×`,
				input: {
					setting: 'billableHours',
					name: 'Billed hours a year',
					value: s.billableHours,
					max: 8760,
					step: 10
				},
				after: 'billed hours: what is left after leave, holidays, sick days and finding work'
			}
		]
	};
}

export function freelanceLines(s: FreelanceSettings): CalculationLine<FreelanceSetting>[] {
	const year = freelanceYear(s);
	const profit = year ? year.revenue - year.costs : null;
	const money = (n: number) => formatCurrency(n, s.currency);

	return [
		{ key: 'invoiced', ...invoiced(s), amount: year?.revenue ?? null },
		{
			key: 'costs',
			label: 'Costs and insurance',
			amount: year?.costs ?? null,
			minus: true,
			details: [
				{
					input: {
						setting: 'costsPerYear',
						name: `Costs and insurance, ${s.currency} a year`,
						value: s.costsPerYear,
						step: 100
					},
					after: `${s.currency} a year: disability cover, an accountant, equipment`
				}
			]
		},
		{
			key: 'pension',
			label: `Pension you put aside, ${plain(s.pensionPct)}%`,
			amount: year?.pension ?? null,
			minus: true,
			details: [
				{
					input: {
						setting: 'pensionPct',
						name: 'Pension you put aside, %',
						value: s.pensionPct,
						max: 100,
						step: 0.5
					},
					after: `% of ${profit == null ? 'profit' : `${money(profit)} profit`}, before tax. Still yours, so counted when an application's Salary tab compares it with a job.`
				}
			]
		},
		{
			key: 'tax',
			label: `Tax, ${plain(s.taxPct)}%`,
			amount: year?.tax ?? null,
			minus: true,
			details: [
				{
					input: { setting: 'taxPct', name: 'Tax, %', value: s.taxPct, max: 100, step: 0.5 },
					after: `% of ${
						year && profit != null
							? `the ${money(profit - year.pension)} left after costs and pension`
							: 'what is left after costs and pension'
					}: income tax and contributions`
				},
				{ before: averageRate('profit') }
			]
		}
	];
}
