/** What matching an export's jobs is said to cost, before the file is sent. */
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';

const data = vi.hoisted((): Record<string, unknown> => ({ matchCredits: 4 }));
vi.mock('$app/state', () => ({ page: { data } }));

const { default: ArchiveJobs } = await import('./ArchiveJobs.svelte');

function text(creditBalance: { available: number; freePlanPause: boolean }) {
	data.creditBalance = creditBalance;
	const { container } = render(ArchiveJobs, { counts: { applied: 2, other: 3 } });
	return container.textContent?.replace(/\s+/g, ' ');
}

it('says what is left, and what happens when that is too little', () => {
	expect(text({ available: 100, freePlanPause: false })).toContain('You have 100.');
	expect(text({ available: 8, freePlanPause: false })).toContain('until your plan renews');
});

it('says when matching starts again on a day the free plan is paused', () => {
	const said = text({ available: 0, freePlanPause: true });
	expect(said).toContain('matching starts at 00:00 UTC');
	expect(said).not.toContain('You have 0');
	expect(said).not.toContain('until your plan renews');
});
