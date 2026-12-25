/**
 * How much fits: the page budgets, and the steps that tighten or loosen one.
 */
import { type Candidate, isDroppable } from './candidates';

export interface SelectionOptions {
	/**
	 * Relevance below which a droppable candidate is a candidate for dropping.
	 * Scale depends on the ranker (cosine vs lexical overlap), so the caller —
	 * which knows which ran — supplies it.
	 */
	floor: number;
	/** Bullets a role keeps no matter what. A role with none reads as padding. */
	minPerParent: number;
	/** Rough character budget for the printed document; NO_PAGE_LIMIT trims nothing. */
	budgetChars: number;
	/** Name of the skill or theme that pinned a candidate, for the reason line. */
	pinnedReason?: (candidate: Candidate) => string;
	/** Why a hidden item was surfaced — see surfaceBar. */
	surfacedReason?: (candidate: Candidate) => string;
	/** Why a skill group was dropped whole. */
	groupDropReason?: (candidate: Candidate) => string;
	/** Why a technology left a role's TECH line. */
	technologyDropReason?: (candidate: Candidate) => string;
	/** Why a hidden parent was brought back, given the item that earned it. */
	restoredParentReason?: (child: Candidate) => string;
	/**
	 * How much better a promoted item must be than the one it displaces. Scale
	 * depends on the ranker, so the caller — which knows which ran — supplies it,
	 * exactly as it does for `floor`. See PROMOTION_MARGIN.
	 */
	promotionMargin: number;
}

/**
 * What one and two A4 pages of the default template hold, measured rather than
 * guessed: rendered and stripped until the PDF changed page count.
 *
 * One page is 7 bullets (824 chars) plus one side project (332), with two skill
 * groups, education and the header taking the rest — and the skills block is
 * expensive per GROUP rather than per skill, since four groups cut to a single
 * skill each still ran to two pages. Re-measure with a browser if the
 * template's spacing changes.
 */
export const PAGE_BUDGETS = { one: 1156, two: 3400 };

/**
 * The budget of a document with no page limit, which a CV is.
 *
 * A CV was trimmed to two pages like a resume, and since it prints more to
 * start with, it lost more: on one application 29 of the base CV's 47 lines
 * went, and it ended up without lines the resume for the same job printed. A
 * CV is the full account, so nothing leaves it for room; tailoring decides
 * what leads and what comes back.
 *
 * It is also what makes a CV hold everything the resume does. Both are the
 * same selection made by the same rules, and the resume is then cut to its
 * pages: a line only a resume run could bring back would break that, which is
 * why waitsForMust asks the same of both. Two exceptions are the applicant's
 * own: a line tagged "resume only", and a switch set by hand.
 */
export const NO_PAGE_LIMIT = Infinity;

/**
 * How far over a page target the content may sit and still be aimed at it.
 *
 * Generous, because missing is cheap now: the fit pass renders the result, and
 * a target it cannot reach falls back to the roomier one and selects again for
 * that. So an optimistic aim costs a few seconds of rendering rather than a
 * gutted document, and the renderer settles what a character count only ever
 * guessed at.
 *
 * Twice over is still a refusal, and a deliberate one: this profile carries
 * 3,502 characters of prose, and one page would have meant dropping two thirds
 * of it — the answer its owner gave when asked was that one page is not worth
 * that. Past this the aim is two pages and the trim only has to fit them.
 */
const BUDGET_SLACK = 2;

/**
 * How many times to re-select and re-render when a document overshoots its page
 * target, and how hard to tighten each time.
 *
 * Each attempt costs a browser render, so this is a budget in seconds as much
 * as in characters. Three is enough to cross a page boundary from either side
 * without turning a click into a minute.
 */
export const FIT_ATTEMPTS = 3;

/**
 * How many times to walk BACK UP once a document fits.
 *
 * `tightenBudget` overshoots on purpose, so the first budget that fits is
 * usually far below the largest one that would have. The opening budget is a
 * guess too, and a low one on the default template: two pages of it were
 * measured holding 3,807 to 5,135 characters. Only "does it fit?" was ever
 * asked, and a document that fits with two-fifths of its last page blank
 * answers that question and still fails the applicant.
 *
 * Measured on one tailored version: the tighten pass landed on two pages with
 * 32 rendered lines on page two, where a full page holds 53. Thirteen
 * achievements had been dropped to buy whitespace.
 *
 * Same cost model as FIT_ATTEMPTS — one render each — and it only runs when the
 * selection left something out, so a document that prints everything pays
 * nothing.
 *
 * Three was enough while it only ran between two tightened budgets: on that
 * version it took page two from 32 rendered lines to 41 and its achievements
 * from 11 to 14, and five changed neither number. Since 2026-12-23 it also runs
 * up from an opening budget that fitted, a bracket about twice as wide, so it
 * gets one more halving.
 *
 * It does NOT reach a full page, and the remaining gap is not attempts. The
 * budget maps onto the selection as a step function — the next budget that
 * restores anything restores a group — so bisecting it cannot land between two
 * steps. Closing that needs a different pass: restore from the ranked tail one
 * item at a time until the render refuses. Not built.
 */
export const LOOSEN_ATTEMPTS = 4;

/**
 * When to stop bisecting, in characters.
 *
 * Roughly one bullet. Below this the search is refining a number the renderer
 * cannot act on: the next item to restore is a whole line or it is nothing.
 */
export const LOOSEN_EPSILON = 120;

/**
 * How many single items the tail pass may try putting back, and how many
 * failures in a row end it.
 *
 * The budget cannot reach the last of a page. `selectForJob` re-runs from
 * scratch at every budget, so a larger one can restore a whole ROLE — header,
 * dates, TECH list, every visibleIfParentShown child — which makes the smallest
 * increment a budget can buy a block rather than a line. Measured on one
 * tailored version: the largest budget that fits and the smallest that does not
 * are one bullet's worth of characters apart, and between them page two goes
 * from 72% full to overflowing. Bisecting a number that moves in blocks cannot
 * land between two of them.
 *
 * So this works on the finished selection instead, one item at a time, which is
 * the grain of what is actually left over. Six renders is the ceiling; two
 * misses in a row is the practical end, because the list is ordered by value and
 * what follows two failures is smaller in every sense.
 */
export const TAIL_RESTORE_ATTEMPTS = 6;
export const TAIL_RESTORE_MISSES = 2;

/**
 * The next budget to try when the document came out too long.
 *
 * Aggressive on purpose. Halving the prose does not halve the pages — the
 * template's fixed height goes nowhere — so scaling by the page ratio
 * undershoots every time and wastes an attempt.
 */
export function tightenBudget(budget: number, pages: number, targetPages: number): number {
	const ratio = targetPages / Math.max(pages, targetPages + 1);
	return Math.max(1, Math.round(budget * ratio * 0.8));
}

/**
 * The smallest page target this document is already close to.
 *
 * One page is right for someone whose material nearly fits it and wrong for
 * someone with fifteen years of it, so it is a property of the profile before
 * it is a preference. Falls back to the largest target, which trims to fit
 * rather than promising anything.
 *
 * It is a guess, and it errs towards two pages on purpose, because the thing
 * that actually decides the page count is invisible from here: the fixed height
 * of the template around the prose — role headers, the skills block, education.
 * Checked against every profile on this instance, it sends three to one page
 * and the rest to two. One of the three cannot reach one page at any budget
 * (its two pages are all shell, with nothing removable), where the effect is
 * nil rather than wrong; another needed to lose 55% of its prose to fit, which
 * is what the slack exists to refuse.
 *
 * Knowing rather than guessing means rendering and counting pages, which needs
 * a browser and a fitting loop.
 */
export function chooseBudget(candidates: Candidate[], budgets = PAGE_BUDGETS): number {
	const printed = candidates
		.filter((c) => (c.visible || c.pinned) && isDroppable(c))
		.reduce((sum, c) => sum + c.chars, 0);
	const targets = Object.values(budgets).sort((a, z) => a - z);
	return targets.find((target) => printed <= target * BUDGET_SLACK) ?? targets[targets.length - 1];
}

export const DEFAULT_SELECTION: Pick<SelectionOptions, 'minPerParent' | 'budgetChars'> = {
	minPerParent: 2,
	// The two-page target, and the default for anyone calling selectForJob
	// directly. The tailoring picks between the two with chooseBudget.
	budgetChars: PAGE_BUDGETS.two
};
