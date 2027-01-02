import { beforeEach, expect, it, vi } from 'vitest';

const plan = vi.hoisted(() => ({
	allowance: 1000,
	periodEnd: null as Date | null,
	renews: true,
	perJob: 4,
	extra: { creditsPerEuro: 100 } as { creditsPerEuro: number } | null
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async () => ({
		allowance: plan.allowance,
		periodEnd: plan.periodEnd,
		renews: plan.renews
	})
}));
vi.mock('#lib/server/billing/plans.ts', () => ({
	get CREDITS_PER_JOB() {
		return plan.perJob;
	},
	getExtraUsage: () => plan.extra
}));

import { usageEstimate } from './usage-estimate.ts';

const once = { jobs: 50, runNow: true, intervalHours: null };
const daily = { ...once, runNow: false, intervalHours: 24 };

beforeEach(() => {
	plan.allowance = 1000;
	plan.periodEnd = new Date('2027-02-01T00:00:00Z');
	plan.renews = true;
	plan.perJob = 4;
	plan.extra = { creditsPerEuro: 100 };
});

it('adds up what a set takes at once', async () => {
	expect(await usageEstimate('u', [once, once])).toBe(
		"Running now takes up to about 40% of the plan's monthly usage."
	);
	expect(await usageEstimate('u', [{ ...once, jobs: 10 }])).toContain('about 4%');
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

it('promises no next month where none follows', async () => {
	plan.renews = false;
	expect(await usageEstimate('u', [daily])).toMatch(/once the plan is used up\.$/);
	// The free plan's comes once.
	plan.periodEnd = null;
	const said = await usageEstimate('u', [daily]);
	expect(said).toContain('about 6 times what the free plan comes with, every month');
	expect(said).not.toContain('monthly usage');
});

it('never says how many credits', async () => {
	expect(await usageEstimate('u', [{ ...daily, runNow: true }])).not.toMatch(/credit|6,?000/i);
});

it('says nothing where usage is not counted', async () => {
	plan.perJob = 0;
	expect(await usageEstimate('u', [daily])).toBeNull();
});
