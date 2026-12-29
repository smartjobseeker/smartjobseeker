import { describe, expect, it } from 'vitest';
import { askPer, offerGap, payMode, prepAsk } from './application-pay.ts';
import { DEFAULT_EMPLOYED, DEFAULT_FREELANCE } from './settings.ts';

const asks = {
	employed: { ...DEFAULT_EMPLOYED, amount: 6000 },
	freelance: { ...DEFAULT_FREELANCE, amount: 70 }
};
const month = (amount: number, currency = 'EUR') => ({
	amount,
	currency,
	period: 'month' as const
});

describe('payMode', () => {
	it('takes an hourly amount for a rate, whatever comes after it', () => {
		expect(payMode([], 'hour', 'year')).toEqual({ mode: 'freelance', known: true });
	});

	it('takes a job that says nothing for a salary, and says it does not know', () => {
		expect(payMode([], null, undefined)).toEqual({ mode: 'employed', known: false });
	});
});

describe('prepAsk', () => {
	it('gives the ask with its other period, holiday pay in the yearly one', () => {
		expect(prepAsk(asks, 'employed', null)).toEqual({
			...month(6000),
			source: 'prep',
			region: null,
			also: { amount: 77760, currency: 'EUR', period: 'year' }
		});
		expect(prepAsk(asks, 'freelance', null)?.also).toEqual({
			amount: 560,
			currency: 'EUR',
			period: 'day'
		});
	});

	it('is null for a kind that is not set up', () => {
		expect(prepAsk({ ...asks, freelance: null }, 'freelance', null)).toBeNull();
		expect(prepAsk({ ...asks, employed: DEFAULT_EMPLOYED }, 'employed', null)).toBeNull();
	});
});

describe('askPer', () => {
	it('goes between month and year both ways', () => {
		const year = askPer(month(6000), 'year', 'EUR', asks, {});
		expect(year?.amount).toBe(77760);
		expect(askPer(year!, 'month', 'EUR', asks, {})?.amount).toBe(6000);
	});

	it('does not turn a salary into a rate, or guess an exchange rate', () => {
		expect(askPer(month(6000), 'hour', 'EUR', asks, {})).toBeNull();
		expect(askPer(month(6000), 'month', 'USD', asks, {})).toBeNull();
	});
});

describe('offerGap', () => {
	const offer = { base: 5000, currency: 'EUR', period: 'monthly' };

	it('is negative for an offer under the ask', () => {
		expect(offerGap(offer, month(6000), asks, {})).toEqual(month(-1000));
	});

	it('is null for an offer that names no currency or no amount', () => {
		expect(offerGap({ ...offer, currency: null }, month(6000), asks, {})).toBeNull();
		expect(offerGap({ ...offer, base: null }, month(6000), asks, {})).toBeNull();
	});
});
