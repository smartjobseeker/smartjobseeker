/**
 * L2: tightening and loosening the selection until the document fills its pages.
 */
import {
	FIT_ATTEMPTS,
	LOOSEN_ATTEMPTS,
	LOOSEN_EPSILON,
	TAIL_RESTORE_ATTEMPTS,
	TAIL_RESTORE_MISSES,
	tightenBudget,
	type Candidate,
	type Decision
} from '#lib/tailoring.ts';
import { countVersionPages } from '#lib/server/profile/page-fit.ts';
import { translatedLocales } from '#lib/server/profile/translations.ts';
import { persistDecisions } from './store';

/**
 * Re-select and re-render until the version fits its page target — and then
 * until it fills it.
 *
 * A run that cannot reach the target falls back to the LARGER one and selects
 * again for it — not to its own first attempt, which was already trimmed for a
 * page it never reached. Half a career removed in pursuit of a page that stayed
 * two is the worst of both, and it is the outcome measuring was meant to end.
 *
 * The walk back up exists for the mirror image of that. `tightenBudget`
 * overshoots deliberately, so the budget that first fits is well under the
 * largest that would have, and "fits" was the only question asked. On one
 * tailored version that produced two pages whose second held 32 rendered lines
 * against a full page's 53 — thirteen achievements dropped to buy whitespace,
 * on a document whose whole purpose is to be read by a person and scanned by a
 * matcher. Both want the page used.
 *
 * Returns the decisions left in place, the page count reached, and the target
 * it settled on. A null count means the renderer could not answer; the first
 * selection stands, which is what happened before any of this existed.
 */
export async function fitToPages(opts: {
	profileId: number;
	versionId: number;
	versionSlug: string;
	docType: string;
	/** Rendered in this template, because page height is a property of it. */
	template: string | null;
	targetPages: number;
	budgetChars: number;
	/** The roomier target to settle for. Null when already at the roomiest. */
	fallback: { targetPages: number; budgetChars: number } | null;
	select: (budget: number) => Decision[];
	/** What the selection ran over, so the tail pass can value what it cut. */
	candidates: Candidate[];
}): Promise<{ decisions: Decision[] | null; pages: number | null; targetPages: number }> {
	const { profileId, versionId, versionSlug, docType, template, targetPages } = opts;
	// English and every language the profile translates into: they share this
	// one selection, and the translation is usually the longer document.
	const locales = [null, ...(await translatedLocales(profileId))];
	const count = () => countVersionPages(profileId, versionSlug, docType, template, locales);

	let budget = opts.budgetChars;
	let pages = await count();

	for (
		let attempt = 1;
		attempt < FIT_ATTEMPTS && pages !== null && pages > targetPages;
		attempt++
	) {
		// The loop only runs while the document is too long, and `pages` was
		// measured at this budget — so on entry it is by definition the budget that
		// overflowed, which is the upper bound the walk back up needs.
		const overflowing = budget;
		budget = tightenBudget(budget, pages, targetPages);
		const tighter = opts.select(budget);
		await persistDecisions(versionId, tighter);
		pages = await count();
		if (pages !== null && pages <= targetPages) {
			const loosened = await loosenToFill(opts, count, {
				fits: { budget, decisions: tighter, pages },
				overflowing
			});
			const filled = await restoreTail(versionId, opts.candidates, count, targetPages, loosened);
			return { ...filled, targetPages: loosened.targetPages };
		}
	}

	if (pages !== null && pages > targetPages && opts.fallback) {
		const full = opts.select(opts.fallback.budgetChars);
		await persistDecisions(versionId, full);
		return { decisions: full, pages: await count(), targetPages: opts.fallback.targetPages };
	}

	// Fit on the first measurement, so nothing was tightened — but the selector
	// still trimmed to the budget it was handed, and that budget is a character
	// count guessing at a page. Re-deriving the standing selection is free: the
	// same pure call over the same candidates the caller already persisted.
	if (pages !== null && pages <= targetPages) {
		const standing = opts.select(opts.budgetChars);
		const filled = await restoreTail(versionId, opts.candidates, count, targetPages, {
			decisions: standing,
			pages
		});
		return { ...filled, targetPages };
	}

	return { decisions: null, pages, targetPages };
}

/**
 * Put single dropped items back until the page will not take another.
 *
 * The budget cannot do this. `selectForJob` re-runs from scratch at each one, so
 * a larger budget can restore a whole role — header, dates, TECH list, every
 * child it hides — and the smallest thing a budget can buy is that block. On one
 * tailored version the largest budget that fits and the smallest that does not
 * sat one bullet apart, with page two 72% full between them. This works on the
 * finished selection instead, at the grain of the leftovers.
 *
 * ## Only un-excluding
 *
 * It restores by DELETING an exclude row, never by adding an include. That is a
 * deliberate limit and it buys the honest version of this feature: a decision
 * carries a reason the applicant reads, and "the selector kept this" and "a
 * later pass put it back" are different claims that would need different
 * wording. Removing a row makes no claim at all — the document simply agrees
 * with the version it is built on again, and the diff gets shorter rather than
 * more confusing. Everything the trim took is reachable this way, because the
 * trim takes by excluding.
 *
 * ## Order
 *
 * Requirements with no evidence left on the page first, then by relevance. By
 * score alone this fills the page with whatever ranked next; uncovered-first
 * finishes the job the coverage guarantee starts, which is putting evidence on
 * the page rather than only keeping it there.
 */
async function restoreTail(
	versionId: number,
	candidates: Candidate[],
	count: () => Promise<number | null>,
	targetPages: number,
	settled: { decisions: Decision[]; pages: number | null }
): Promise<{ decisions: Decision[]; pages: number | null }> {
	const key = (d: { entityType: string; entityId: number }) => `${d.entityType}:${d.entityId}`;
	const byKey = new Map(candidates.map((c) => [key(c), c]));
	const excluded = settled.decisions.filter((d) => d.action === 'exclude');
	if (excluded.length === 0) return settled;

	// What the page still says, so "uncovered" means uncovered on the document
	// rather than uncovered in the profile.
	const gone = new Set(excluded.map(key));
	const covered = new Set(
		candidates.filter((c) => !gone.has(key(c))).flatMap((c) => c.covers ?? [])
	);
	const value = (c: Candidate | undefined) => (c?.covers?.some((req) => !covered.has(req)) ? 1 : 0);

	const queue = excluded
		.map((d) => ({ row: d, candidate: byKey.get(key(d)) }))
		.filter((x) => x.candidate)
		.sort(
			(a, z) =>
				value(z.candidate) - value(a.candidate) ||
				(z.candidate?.score ?? 0) - (a.candidate?.score ?? 0)
		);

	let kept = settled.decisions;
	let pages = settled.pages;
	let persisted = kept;
	let misses = 0;

	for (
		let attempt = 0;
		attempt < TAIL_RESTORE_ATTEMPTS && misses < TAIL_RESTORE_MISSES;
		attempt++
	) {
		const next = queue.shift();
		if (!next) break;
		const trial = kept.filter((d) => d !== next.row);
		await persistDecisions(versionId, trial);
		persisted = trial;
		const p = await count();
		if (p !== null && p <= targetPages) {
			kept = trial;
			pages = p;
			misses = 0;
			// Its coverage now counts, so the next item is valued against a page
			// that already says this.
			for (const req of next.candidate?.covers ?? []) covered.add(req);
		} else {
			// Includes a null count, for the same reason the loosen pass treats one
			// as overflow: an unanswerable render is not evidence that more fits.
			misses++;
		}
	}

	if (persisted !== kept) await persistDecisions(versionId, kept);
	return { decisions: kept, pages };
}

/**
 * Bisect between the budget that fits and the one that overflowed, keeping the
 * largest that still fits.
 *
 * Rank order is what makes this safe to do blind: `select` at a larger budget
 * restores the next-most-relevant items, never arbitrary ones, so a bigger
 * document here is a strictly better-informed one rather than merely a fuller
 * page.
 *
 * The persisted decisions are always the best ones seen. A probe that overflows
 * writes its selection to the database on the way past, so the winner is
 * re-persisted before returning — otherwise the document left standing is the
 * one that did not fit.
 */
async function loosenToFill(
	opts: { versionId: number; targetPages: number; select: (budget: number) => Decision[] },
	count: () => Promise<number | null>,
	start: {
		fits: { budget: number; decisions: Decision[]; pages: number };
		overflowing: number;
	}
): Promise<{ decisions: Decision[]; pages: number | null; targetPages: number }> {
	const { versionId, targetPages } = opts;
	let lo = start.fits.budget;
	let hi = start.overflowing;
	let best = start.fits;
	let persisted = lo;

	for (let attempt = 0; attempt < LOOSEN_ATTEMPTS && hi - lo > LOOSEN_EPSILON; attempt++) {
		const mid = Math.round((lo + hi) / 2);
		const candidate = opts.select(mid);
		await persistDecisions(versionId, candidate);
		persisted = mid;
		const pages = await count();
		if (pages !== null && pages <= targetPages) {
			lo = mid;
			best = { budget: mid, decisions: candidate, pages };
		} else {
			// Includes a null count: an unanswerable render is not evidence that a
			// roomier document fits, and treating it as one would ship the overflow.
			hi = mid;
		}
	}

	if (persisted !== best.budget) await persistDecisions(versionId, best.decisions);
	return { decisions: best.decisions, pages: best.pages, targetPages };
}
