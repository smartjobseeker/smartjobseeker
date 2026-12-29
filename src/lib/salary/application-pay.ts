/**
 * What one application's pay comes down to, for its Salary tab: which kind of
 * pay the job is about, what the applicant asks for it, and how that sits
 * beside what was offered.
 */
import {
	convertCurrency,
	normalizeSalaryPeriod,
	type FxRates,
	type SalaryPeriod
} from './conversion.ts';
import { postedPayKind, type Asks } from './pay-fit.ts';
import { askForJob, modesForJobTypes, type SalaryMode } from './settings.ts';
import { grossPayPerYear } from './take-home.ts';

const HOURS_PER_DAY = 8;

export type AskAmount = { amount: number; currency: string; period: SalaryPeriod };

export type ApplicationAsk = AskAmount & {
	/** Set for this application, or worked out from Salary Prep. */
	source: 'saved' | 'prep';
	/** The region whose ask it is, when Salary Prep has one of its own for it. */
	region: string | null;
	/** The same ask per the other period it is quoted in, if there is one. */
	also: AskAmount | null;
};

/**
 * Whether this job is about a salary or a freelance rate, and whether that is
 * known. An offer says it best, then the pay in the posting, then the kind of
 * job. A job that says nothing is taken for a salary, and so is not `known`.
 */
export function payMode(
	jobTypes: readonly string[],
	...periods: (string | null | undefined)[]
): { mode: SalaryMode; known: boolean } {
	for (const period of periods) {
		const mode = postedPayKind(normalizeSalaryPeriod(period), jobTypes);
		if (mode) return { mode, known: true };
	}
	const modes = modesForJobTypes(jobTypes);
	return { mode: modes[0], known: modes.length === 1 };
}

/** The Salary Prep ask for a job as a salary or as a rate, null when that one is not set up. */
export function prepAsk(
	asks: Asks,
	mode: SalaryMode,
	region: string | null | undefined
): ApplicationAsk | null {
	const settings = asks[mode];
	const ask = settings && askForJob(settings, region);
	if (!ask) return null;
	const { amount, currency } = ask;
	const period = mode === 'employed' ? asks.employed!.period : asks.freelance!.unit;
	const other: SalaryPeriod | null =
		period === 'month' && mode === 'employed'
			? 'year'
			: period === 'year'
				? 'month'
				: period === 'hour'
					? 'day'
					: period === 'day'
						? 'hour'
						: null;
	const own = { amount, currency, period };
	return {
		...own,
		source: 'prep',
		region: ask.region,
		also: other && askPer(own, other, currency, asks, {})
	};
}

/**
 * An ask per another period and in another currency, or null where that takes a
 * guess: a salary is not a rate, and a missing exchange rate is not 1. A yearly
 * salary includes the holiday pay a monthly one is quoted before.
 */
export function askPer(
	ask: AskAmount,
	period: SalaryPeriod,
	currency: string,
	asks: Asks,
	rates: FxRates
): AskAmount | null {
	let amount: number;
	if (ask.period === period) {
		amount = ask.amount;
	} else if (ask.period === 'month' && period === 'year') {
		amount = grossPayPerYear(asks.employed ?? { extraPayPct: 0 }, ask.amount, 'month');
	} else if (ask.period === 'year' && period === 'month') {
		amount = ask.amount / grossPayPerYear(asks.employed ?? { extraPayPct: 0 }, 1, 'month');
	} else if (ask.period === 'hour' && period === 'day') {
		amount = ask.amount * HOURS_PER_DAY;
	} else if (ask.period === 'day' && period === 'hour') {
		amount = ask.amount / HOURS_PER_DAY;
	} else {
		return null;
	}
	const converted = convertCurrency(amount, ask.currency, currency, rates);
	return converted == null ? null : { amount: Math.round(converted), currency, period };
}

/**
 * How far an offer is from the ask, in the offer's own terms: negative when it
 * is under. Null when the two can't be compared, an offer that names no
 * currency included.
 */
export function offerGap(
	offer: { base: number | null; currency: string | null; period: string | null },
	ask: AskAmount | null,
	asks: Asks,
	rates: FxRates
): AskAmount | null {
	const period = normalizeSalaryPeriod(offer.period);
	if (offer.base == null || !offer.currency || !period || !ask) return null;
	const comparable = askPer(ask, period, offer.currency, asks, rates);
	return comparable && { ...comparable, amount: offer.base - comparable.amount };
}
