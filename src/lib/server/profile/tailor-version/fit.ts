/**
 * L2: tightening and loosening the selection until the document fills its pages.
 *
 * Resumes only. A CV has no page limit (NO_PAGE_LIMIT in $lib/tailoring) and
 * never comes here.
 */
import {
	canBringBack,
	DROPPABLE_ENTITIES,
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
import { persistDecisions } from './store';

/** Puts a selection on the version and counts its pages; null is "unknown". */
type Measure = (decisions: Decision[]) => Promise<number | null>;

/** One budget tried, and what it rendered to. */
interface Probe {
	budget: number;
	decisions: Decision[];
	pages: number;
}

/**
 * Fit the version to its page target, in the language it is sent in, and leave
 * the fullest selection that fits on it.
 *
 * Only that language (2026-12-23). Every language the profile is translated
 * into used to have to fit, because they share the one selection, and a Dutch
 * translation runs longer: a CV sent in English was cut to the bone for a
 * Dutch copy nobody had asked for. A language it is not sent in may now run
 * onto another page; sending it in that one and regenerating fits it there.
 */
export async function fitToPages(opts: {
	profileId: number;
	versionId: number;
	versionSlug: string;
	docType: string;
	/** Rendered in this template, because page height is a property of it. */
	template: string | null;
	/** The language it is sent in; null is English. */
	locale: string | null;
	targetPages: number;
	budgetChars: number;
	select: (budget: number) => Decision[];
	/** What the selection ran over, so the tail pass can value what it cut. */
	candidates: Candidate[];
}): Promise<{ decisions: Decision[]; pages: number | null }> {
	const { profileId, versionId, versionSlug, docType, template, locale } = opts;
	let persisted: Decision[] | null = null;
	const persist = async (decisions: Decision[]) => {
		await persistDecisions(versionId, decisions);
		persisted = decisions;
	};
	const fitted = await fillPages({
		...opts,
		measure: async (decisions) => {
			await persist(decisions);
			return countVersionPages(profileId, versionSlug, docType, template, [locale]);
		}
	});
	// Every probe is written on its way past, so the winner is written last.
	if (persisted !== fitted.decisions) await persist(fitted.decisions);
	return fitted;
}

/**
 * The search itself: the fullest selection that renders to the target.
 *
 * Down first, while the document is too long, then back up. The walk up is what
 * keeps the fit honest. "Does it fit?" alone landed one version on two pages
 * whose second held 32 rendered lines against a full page's 53, thirteen
 * achievements dropped to buy whitespace. And it has to run from an opening
 * budget that fitted as well as from a tightened one, because that budget is
 * a guess: 3,400 characters, for a base resume that holds 5,135 on its two
 * pages.
 *
 * A target nothing reaches is given up for the page count the document does
 * have, and that is filled instead. Half a career removed in pursuit of a page
 * it was never going to reach is the worst of both, and until 2026-12-23 that
 * is what a two-page target left behind: the tightest attempt, still on three.
 *
 * An unanswered count proves nothing, so the opening selection stands.
 */
export async function fillPages(opts: {
	candidates: Candidate[];
	targetPages: number;
	budgetChars: number;
	select: (budget: number) => Decision[];
	measure: Measure;
}): Promise<{ decisions: Decision[]; pages: number | null }> {
	const { candidates, select, measure } = opts;
	const probes: Probe[] = [];
	let budget = opts.budgetChars;
	for (let attempt = 0; attempt < FIT_ATTEMPTS; attempt++) {
		const decisions = select(budget);
		const pages = await measure(decisions);
		if (pages === null) return probes[0] ?? { decisions, pages };
		probes.push({ budget, decisions, pages });
		if (pages <= opts.targetPages) break;
		budget = tightenBudget(budget, pages, opts.targetPages);
	}

	const targetPages = Math.max(opts.targetPages, probes[probes.length - 1].pages);
	const byBudget = [...probes].sort((a, z) => a.budget - z.budget);
	const fits = byBudget.filter((p) => p.pages <= targetPages).at(-1)!;
	const over = byBudget.find((p) => p.pages > targetPages);
	const loosened = await loosenToFill({ select, measure, targetPages }, fits, {
		budget: over?.budget ?? everythingChars(candidates),
		decisions: over?.decisions ?? null
	});
	const { decisions, pages } = loosened;
	return restoreTail(candidates, measure, targetPages, { decisions, pages });
}

/** What the document would hold with nothing trimmed: the top of the search. */
function everythingChars(candidates: Candidate[]): number {
	return candidates
		.filter((c) => DROPPABLE_ENTITIES.includes(c.entityType) && (c.visible || canBringBack(c)))
		.reduce((sum, c) => sum + c.chars, 0);
}

/** Whether two selections print the same document. */
function sameSelection(a: Decision[], z: Decision[] | null): boolean {
	if (!z || a.length !== z.length) return false;
	const key = (d: Decision) => `${d.entityType}:${d.entityId}:${d.action}:${d.sort}`;
	const rows = new Set(z.map(key));
	return a.every((d) => rows.has(key(d)));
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
	candidates: Candidate[],
	measure: Measure,
	targetPages: number,
	settled: { decisions: Decision[]; pages: number }
): Promise<{ decisions: Decision[]; pages: number }> {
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
	let misses = 0;

	for (
		let attempt = 0;
		attempt < TAIL_RESTORE_ATTEMPTS && misses < TAIL_RESTORE_MISSES;
		attempt++
	) {
		const next = queue.shift();
		if (!next) break;
		const trial = kept.filter((d) => d !== next.row);
		const p = await measure(trial);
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

	return { decisions: kept, pages };
}

/**
 * Bisect between the budget that fits and the one that does not, keeping the
 * largest that still fits.
 *
 * Rank order is what makes this safe to do blind: `select` at a larger budget
 * restores the next-most-relevant items, never arbitrary ones, so a bigger
 * document here is a strictly better-informed one rather than merely a fuller
 * page.
 *
 * A budget whose selection was already rendered costs no attempt: a budget
 * moves the page in steps, and its answer is known.
 */
async function loosenToFill(
	opts: { select: (budget: number) => Decision[]; measure: Measure; targetPages: number },
	fits: Probe,
	/** The smallest budget known, or taken, not to fit; no decisions when never tried. */
	over: { budget: number; decisions: Decision[] | null }
): Promise<Probe> {
	let best = fits;
	let { budget: hi, decisions: tooLong } = over;

	let attempt = 0;
	while (attempt < LOOSEN_ATTEMPTS && hi - best.budget > LOOSEN_EPSILON) {
		const mid = Math.round((best.budget + hi) / 2);
		const decisions = opts.select(mid);
		if (sameSelection(decisions, best.decisions)) {
			best = { ...best, budget: mid };
			continue;
		}
		if (sameSelection(decisions, tooLong)) {
			hi = mid;
			continue;
		}
		attempt++;
		const pages = await opts.measure(decisions);
		if (pages !== null && pages <= opts.targetPages) {
			best = { budget: mid, decisions, pages };
		} else {
			// Includes a null count: an unanswerable render is not evidence that a
			// roomier document fits, and treating it as one would ship the overflow.
			hi = mid;
			tooLong = decisions;
		}
	}
	return best;
}
