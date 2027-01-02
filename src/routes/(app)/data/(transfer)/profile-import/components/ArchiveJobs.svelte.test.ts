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
	freePlanPause: false
};

/** For five jobs, which cost 20. */
function text(creditBalance: Partial<typeof plan>) {
	data.creditBalance = { ...plan, ...creditBalance };
	const { container } = render(ArchiveJobs, { counts: { applied: 2, other: 3 } });
	return container.textContent?.replace(/\s+/g, ' ');
}

it('says what is left, and what happens when that is too little', () => {
	expect(text({})).toContain('You have 100.');
	expect(text({ used: 95, extra: 3 })).toContain('You have 8.');
	expect(text({ used: 92 })).toContain('until your plan renews');
});

it('says that matching goes on the next day when only today has too little', () => {
	const said = text({ dailyLimit: 30, usedToday: 15 });
	expect(said).toContain('You have 100.');
	expect(said).toContain('at most 30 a day');
	expect(said).not.toContain('until your plan renews');
	expect(text({ dailyLimit: 30, usedToday: 10 })).not.toContain('a day');
});

it('says when matching starts again on a day the free plan is paused', () => {
	const said = text({ freePlanPause: true });
	expect(said).toContain('matching starts at 00:00 UTC');
	expect(said).not.toContain('You have');
	expect(said).not.toContain('until your plan renews');
});
