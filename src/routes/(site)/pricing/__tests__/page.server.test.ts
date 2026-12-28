/** The pricing page offers what this server can sell, and no more. */
import { beforeEach, expect, it, vi } from 'vitest';

const stripe = vi.hoisted(() => ({ price: null as string | null }));
const limits = {
	profiles: 1,
	resumeVersions: 3,
	maxDocumentProjects: 1,
	maxDocumentBytes: 1024,
	extraCredits: true
};
vi.mock('#lib/server/billing/plans.ts', () => ({
	getPlans: () => [
		{ id: 'free', name: 'Free', priceMonthly: 0, stripePriceId: null, limits, usageExample: [] },
		{
			id: 'paid',
			name: 'Paid',
			priceMonthly: 900,
			stripePriceId: stripe.price,
			limits,
			usageExample: []
		}
	],
	getExtraUsage: () => ({ amountsEuro: [5], creditsPerEuro: 100, stripePriceId: stripe.price }),
	CREDIT_COST_EXAMPLES: { letter: { label: 'A letter', avgCredits: 10, note: '' } }
}));
vi.mock('#lib/server/auth/registration.ts', () => ({ registrationOpen: () => true }));

import { load } from '../+page.server.ts';

interface Pricing {
	plans: {
		id: string;
		priceMonthly: number;
		available: boolean;
		limits: { extraCredits: boolean };
	}[];
	extraUsageFromEuro: number | null;
	costExamples: { label: string; euros: number }[];
}
const page = async () => (await load({ locals: {} } as never)) as Pricing;

beforeEach(() => {
	stripe.price = null;
});

it('sells nothing on a server without Stripe, and still shows what the plans will cost', async () => {
	const { plans, extraUsageFromEuro, costExamples } = await page();
	expect(plans.map((p) => [p.id, p.priceMonthly, p.available])).toEqual([
		['free', 0, true],
		['paid', 900, false]
	]);
	expect(plans.some((p) => p.limits.extraCredits)).toBe(false);
	expect(extraUsageFromEuro).toBeNull();
	expect(costExamples).toEqual([]);
});

it('sells the paid plans and extra usage once they have a price at Stripe', async () => {
	stripe.price = 'price_1';
	const { plans, extraUsageFromEuro, costExamples } = await page();
	expect(plans.every((p) => p.available && p.limits.extraCredits)).toBe(true);
	expect(extraUsageFromEuro).toBe(5);
	expect(costExamples).toEqual([{ label: 'A letter', euros: 0.1 }]);
});
