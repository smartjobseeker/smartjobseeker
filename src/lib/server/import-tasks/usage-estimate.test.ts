import { beforeEach, expect, it, vi } from 'vitest';

const plan = vi.hoisted(() => ({
	allowance: 1000,
	examples: {} as Record<string, { avgCredits: number }>,
	extra: { creditsPerEuro: 100 } as { creditsPerEuro: number } | null
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({ allowance: plan.allowance })
}));
vi.mock('#lib/server/billing/plans.ts', () => ({
	get CREDIT_COST_EXAMPLES() {
		return plan.examples;
	},
	getExtraUsage: () => plan.extra
}));

import { usageEstimate } from './usage-estimate.ts';

const once = { jobs: 25, isFeed: false, runNow: true, intervalHours: null };
const daily = { ...once, runNow: false, intervalHours: 24 };

beforeEach(() => {
	plan.allowance = 1000;
	plan.examples = { importLocal: { avgCredits: 800 }, importFeed: { avgCredits: 350 } };
	plan.extra = { creditsPerEuro: 100 };
});

it('adds up what a set takes at once, a feed for less than a browser', async () => {
	expect(await usageEstimate('u', [once, once])).toBe(
		"Running now takes up to about 40% of the plan's monthly usage."
	);
	expect(await usageEstimate('u', [{ ...once, isFeed: true }])).toContain('about 9%');
	plan.allowance = 50_000;
	expect(await usageEstimate('u', [once])).toContain('takes less than 1%');
});

it('says what a schedule takes a month, and what goes past the plan in euros', async () => {
	const said = await usageEstimate('u', [{ ...daily, runNow: true }]);
	expect(said).toContain("Running now takes up to about 20% of the plan's monthly usage");
	expect(said).toContain("about 6 times the plan's monthly usage, every month");
	expect(said).toContain('needs extra usage (about €50 a month)');
	expect(said).toContain('imports stop once the plan is used up, and the schedule goes on when');

	expect(await usageEstimate('u', [{ ...daily, intervalHours: 336, jobs: 10 }])).not.toContain('€');
});

it('never says how many credits', async () => {
	expect(await usageEstimate('u', [{ ...daily, runNow: true }])).not.toMatch(/credit|6,?000/i);
});

it('says nothing where usage is not counted', async () => {
	plan.examples = {};
	expect(await usageEstimate('u', [daily])).toBeNull();
});
