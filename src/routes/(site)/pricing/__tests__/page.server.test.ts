/** The pricing page offers what this server can sell, and no more. */
import { beforeEach, expect, it, vi } from 'vitest';

const stripe = vi.hoisted(() => ({
	month: null as string | null,
	pass: null as string | null,
	extra: ''
}));
const limits = { profiles: 1, credits: 500, maxDocumentProjects: 1, maxStorageBytes: 1024 };
const common = { description: '', limits, includes: ['Everything'] };
vi.mock('#lib/server/billing/plans.ts', () => ({
	getPlans: () => [
		{ id: 'free', name: 'Free', priceMonthly: 0, stripePriceId: null, pass: null, ...common },
		{
			id: 'paid',
			name: 'Paid',
			priceMonthly: 900,
			stripePriceId: stripe.month,
			pass: { months: 3, price: 2100, stripePriceId: stripe.pass },
			...common
		}
	],
	getExtraUsage: () => ({ amountsEuro: [5], creditsPerEuro: 100, stripePriceId: stripe.extra }),
	CREDIT_COST_EXAMPLES: { letter: { label: 'A letter', avgCredits: 10 } }
}));
vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => true }));

import { load } from '../+page.server.ts';

interface Pricing {
	plans: {
		id: string;
		priceMonthly: number;
		pass: { months: number; price: number } | null;
		available: boolean;
		limits: object;
	}[];
	extraUsageFromEuro: number | null;
	costExamples: { label: string; euros: number }[];
}
const page = async () => (await load({ locals: {} } as never)) as Pricing;

beforeEach(() => {
	Object.assign(stripe, { month: null, pass: null, extra: '' });
});

it('sells nothing on a server without Stripe, and still shows what the plans will cost', async () => {
	const { plans, extraUsageFromEuro, costExamples } = await page();
	expect(plans.map((p) => [p.id, p.priceMonthly, p.pass, p.available])).toEqual([
		['free', 0, null, true],
		['paid', 900, { months: 3, price: 2100 }, false]
	]);
	expect(extraUsageFromEuro).toBeNull();
	expect(costExamples).toEqual([]);
});

it('sells the paid plan and extra usage once they have a price at Stripe', async () => {
	Object.assign(stripe, { month: 'price_1', pass: 'price_2', extra: 'price_3' });
	const { plans, extraUsageFromEuro, costExamples } = await page();
	expect(plans.every((p) => p.available)).toBe(true);
	expect(extraUsageFromEuro).toBe(5);
	expect(costExamples).toEqual([{ label: 'A letter', euros: 0.1 }]);
});

it('has the paid plan for sale with either of its two prices', async () => {
	stripe.pass = 'price_2';
	expect((await page()).plans.every((p) => p.available)).toBe(true);
});

it('tells no browser how many credits a plan has, nor a price id', async () => {
	Object.assign(stripe, { month: 'price_1', pass: 'price_2', extra: 'price_3' });
	expect(JSON.stringify(await page())).not.toMatch(/credits|price_/);
});
