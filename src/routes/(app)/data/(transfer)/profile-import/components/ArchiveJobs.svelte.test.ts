/** What matching an export's jobs is said to cost, before the file is sent. */
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';

const data = vi.hoisted((): Record<string, unknown> => ({ matchCredits: 4 }));
vi.mock('$app/state', () => ({ page: { data } }));

const { default: ArchiveJobs } = await import('./ArchiveJobs.svelte');

const plan = {
	used: 0,
	allowance: 100,
	extra: 0,
	usedToday: 0,
	dailyLimit: 0,
	freePlanPause: false,
	renews: true
};

/** For five jobs, which cost 20. */
function text(creditBalance: Partial<typeof plan>) {
	data.creditBalance = { ...plan, ...creditBalance };
	const { container } = render(ArchiveJobs, { counts: { applied: 2, other: 3 } });
	return container.textContent?.replace(/\s+/g, ' ');
}

it('says how much of what is left it takes, and what happens when that is too little', () => {
	expect(text({})).toContain('about 20% of what you have left');
	expect(text({ used: 50, extra: 10 })).toContain('about 34% of what you have left');
	expect(text({ used: 92 })).toContain('until your plan starts again or you add extra usage');
	// The free plan's comes once, and a plan in its last month doesn't start again.
	expect(text({ used: 92, renews: false })).toContain('the rest wait until you add extra usage');
});

it('shows nobody a number of credits', () => {
	for (const balance of [{}, { used: 92 }, { dailyLimit: 30, usedToday: 15 }]) {
		expect(text(balance)).not.toContain('credit');
	}
});

it('says that matching goes on the next day when only today has too little', () => {
	const said = text({ dailyLimit: 30, usedToday: 15 });
	expect(said).toContain('about 20% of what you have left');
	expect(said).toContain('goes on after 00:00 UTC');
	expect(said).not.toContain('starts again');
	expect(text({ dailyLimit: 30, usedToday: 10 })).not.toContain('00:00 UTC');
});

it('says when matching starts again on a day the free plan is paused', () => {
	const said = text({ freePlanPause: true });
	expect(said).toContain('matching starts at 00:00 UTC');
	expect(said).not.toContain('goes on after');
});
