/**
 * The search for the fullest selection that fits its pages.
 *
 * The renderer is a function from what prints to a page count here, so each
 * case can say exactly what a page holds and check what was left on it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectForJob, type Candidate, type Decision } from '#lib/tailoring.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';

const { persist, countPages } = vi.hoisted(() => ({
	persist: vi.fn(async (_versionId: number, _decisions: unknown) => {}),
	countPages: vi.fn(async (..._args: unknown[]): Promise<number | null> => 2)
}));
vi.mock('../tailor-version/store', () => ({ persistDecisions: persist }));
vi.mock('#lib/server/profile/page-fit.ts', () => ({ countVersionPages: countPages }));

import { fillPages, fitToPages } from '../tailor-version/fit';

/** Lines of 100 characters on one role, the first the most relevant. */
const lines = (n: number): Candidate[] =>
	Array.from({ length: n }, (_, i) => ({
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId: i + 1,
		parentId: 10,
		label: `line ${i + 1}`,
		chars: 100,
		visible: true,
		pinned: false,
		score: 0.9 - i * 0.005
	}));

function setup(candidates: Candidate[], charsPerPage: number, fixedPages = 0) {
	const chars = (ds: Decision[]) => {
		const out = new Set(ds.filter((d) => d.action === 'exclude').map((d) => d.entityId));
		return candidates.filter((c) => !out.has(c.entityId)).reduce((sum, c) => sum + c.chars, 0);
	};
	const measure = vi.fn(
		async (ds: Decision[]): Promise<number | null> =>
			fixedPages + Math.ceil(chars(ds) / charsPerPage)
	);
	const select = (budgetChars: number) =>
		selectForJob(candidates, { floor: 0.1, minPerParent: 2, promotionMargin: 9, budgetChars });
	return { chars, measure, select, candidates };
}

describe('fillPages', () => {
	it('renders once when everything prints and fits', async () => {
		const s = setup(lines(20), 1500);
		const result = await fillPages({ ...s, targetPages: 2, budgetChars: 3400 });
		expect(result).toEqual({ decisions: [], pages: 2 });
		expect(s.measure).toHaveBeenCalledTimes(1);
	});

	it('walks up from an opening budget that fitted, to what the pages hold', async () => {
		// 60 lines, and two pages hold 50 of them where the budget guessed 34.
		const s = setup(lines(60), 2500);
		const result = await fillPages({ ...s, targetPages: 2, budgetChars: 3400 });
		expect(result.pages).toBe(2);
		expect(s.chars(result.decisions)).toBeGreaterThanOrEqual(4900);
	});

	it('tightens a document that is too long, and still fills it', async () => {
		const s = setup(lines(60), 1200);
		const result = await fillPages({ ...s, targetPages: 2, budgetChars: 3400 });
		expect(result.pages).toBe(2);
		expect(s.chars(result.decisions)).toBeGreaterThanOrEqual(2300);
	});

	it('fills the pages it has when the target is out of reach', async () => {
		// Two pages of fixed height around the prose: two pages is not on offer
		// at any budget, and three hold 5,000 characters. It used to be left with
		// the tightest attempt, still on three pages.
		const s = setup(lines(60), 5000, 2);
		const result = await fillPages({ ...s, targetPages: 2, budgetChars: 3400 });
		expect(result.pages).toBe(3);
		expect(s.chars(result.decisions)).toBeGreaterThanOrEqual(4900);
	});

	it('gives up one page for two', async () => {
		const s = setup(lines(20), 900, 1);
		const result = await fillPages({ ...s, targetPages: 1, budgetChars: 1156 });
		expect(result.pages).toBe(2);
		expect(s.chars(result.decisions)).toBeGreaterThanOrEqual(800);
	});

	it('keeps the opening selection when the renderer cannot answer', async () => {
		const s = setup(lines(60), 1200);
		s.measure.mockResolvedValue(null);
		const result = await fillPages({ ...s, targetPages: 2, budgetChars: 3400 });
		expect(result).toEqual({ decisions: s.select(3400), pages: null });
		expect(s.measure).toHaveBeenCalledTimes(1);
	});
});

describe('fitToPages', () => {
	beforeEach(() => {
		persist.mockClear();
		countPages.mockReset();
	});

	it('counts the language it is sent in, and leaves the winner on the version', async () => {
		const s = setup(lines(60), 1200);
		// What is on the version is what the renderer sees.
		countPages.mockImplementation(async () =>
			s.measure(persist.mock.calls.at(-1)![1] as Decision[])
		);
		const result = await fitToPages({
			profileId: 1,
			versionId: 7,
			versionSlug: 'app-1',
			docType: 'resume',
			template: null,
			locale: 'nl',
			targetPages: 2,
			budgetChars: 3400,
			select: s.select,
			candidates: s.candidates
		});
		expect(countPages).toHaveBeenCalledWith(1, 'app-1', 'resume', null, ['nl']);
		expect(result.pages).toBe(2);
		expect(persist).toHaveBeenLastCalledWith(7, result.decisions);
	});
});
