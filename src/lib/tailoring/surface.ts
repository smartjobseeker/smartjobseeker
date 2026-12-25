/**
 * Which items may come back onto the document, and how strong a claim each has.
 */
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { type Candidate, isDroppable } from './candidates';
import { DEFAULT_SELECTION } from './budget';

/**
 * The bar a hidden item must clear to be worth surfacing — and the same one the
 * warning about omitted evidence uses, deliberately: the page said this bullet
 * outranks half of what the document shows, so the generator had better act on
 * the same sentence rather than a neighbouring one.
 *
 * Relative, not absolute. An embedding floor tuned for retrieval says "somewhat
 * related to this job", which most of a career is. The question worth asking is
 * comparative — more relevant than the median of what already prints — which
 * calibrates per document and per job, and says nothing when the selection is
 * already sensible.
 */
export function surfaceBar(candidates: Candidate[], floor: number): number {
	const shown = candidates
		.filter((c) => c.visible && isDroppable(c))
		.map((c) => c.score)
		.sort((a, z) => a - z);
	return shown.length > 0 ? Math.max(floor, shown[Math.floor(shown.length / 2)]) : floor;
}

/**
 * How much relevance an item at the far end of a career loses when the question
 * is whether to overrule the applicant's own judgement about it.
 */
export const RECENCY_PENALTY = 0.35;

/**
 * What each kind of hold-back costs an item competing to be surfaced.
 *
 * The tag vocabulary makes three different statements and they deserve three
 * different answers:
 *
 * - A **version tag** says "this is my Django resume". That is an answer for a
 *   class of jobs, written before this job existed, and tailoring is the thing
 *   that gets to disagree with it. It costs nothing.
 * - **"CV only"** says "over-complete for a short document". That is a judgement
 *   about focus, and focus is what a targeted resume revisits — but the
 *   applicant meant it, so the item has to be clearly better than what it
 *   displaces.
 * - **Profile-only** says "off my documents". The strongest thing they can say
 *   short of deleting it, and priced accordingly.
 *
 * None of them is a veto. Every one of these items is on the page the moment a
 * job is actually about it, which is the whole reason to consider them at all.
 */
export const HOLD_BACK_PENALTY = { template: 0.25, profile: 0.5 } as const;

/**
 * Age below which nothing is discounted at all, and from which the penalty
 * ramps up rather than starting at zero.
 *
 * The complaint this answers is about work from fifteen years ago, not from
 * last year, and a rule that shaves something off everything not written this
 * morning would be a different rule. It also keeps the discount away from the
 * lexical fallback's coarse scores: those come out as small integers, so the
 * bar routinely lands exactly on one, and a 3% discount on a two-year-old role
 * would be the whole decision. Measured on a real profile, a role that ended
 * last year scored 0.07 and was flipping items out at the bar.
 */
export const RECENCY_GRACE = 0.35;

/**
 * How many bullets a role keeps however tight the page is: one more than the
 * plain minimum for every three years in a recent role, up to five.
 *
 * The minimum was two for every role, and the page trim ranks every bullet
 * against every other, so a long role whose lines read less like a posting
 * than a newer role's went down to two. One application: twelve bullets for a
 * fourteen-month role and two for nine and a half years as Lead Engineer at
 * Initech, the second most recent job on the page. A reader takes a resume a
 * role at a time, and a long, recent role told in two lines reads as one that
 * did not matter.
 *
 * "Recent" is the age discount's grace band (RECENCY_GRACE): further back than
 * that, which era a resume covers is the applicant's own call (see
 * OLD_ENOUGH_TO_LEAVE_ALONE). The numbers are a first answer, and the tailoring
 * golden set is what should tune them.
 */
export const ROLE_FLOOR = { yearsPerLine: 3, max: 5 } as const;

export function roleFloorFor(
	years: number,
	age: number,
	minimum = DEFAULT_SELECTION.minPerParent
): number {
	if (!(years > 0) || age > RECENCY_GRACE) return minimum;
	return Math.max(
		minimum,
		Math.min(ROLE_FLOOR.max, minimum + Math.floor(years / ROLE_FLOOR.yearsPerLine))
	);
}

/**
 * Past this, a whole role is history rather than news, and the applicant's
 * decision to keep it off a document stands unexamined.
 *
 * Age DISCOUNTS an item (D9, D10) — never vetoes one, because a job can be about
 * exactly the old thing. A container is the case that argues the other way. "My
 * resume covers the last decade" is a judgement about an era, not about one job,
 * and re-opening it per application is the opposite of what a per-job feature is
 * for. Measured against this profile: two roles that ended in 2011 and 2013,
 * named for bullets like "promoted to mid-level developer" scoring against a
 * Lead Software Engineer post on word overlap alone.
 *
 * 0.5 is half the applicant's own career, capped by OLD_YEARS in absolute terms
 * — the same two-measures-must-agree scale everything else here uses.
 */
export const OLD_ENOUGH_TO_LEAVE_ALONE = 0.5;

/**
 * Relevance as the surfacing decision reads it: discounted by age.
 *
 * Deliberately not applied to ranking or to trimming. An applicant who tagged
 * a role "CV only" because it is fifteen years old has already said what they
 * think, and this feature's licence to overrule that comes from the item being
 * unusually relevant — so age raises the bar for overruling rather than
 * demoting the work itself. Discounting the score everywhere would push a
 * genuinely relevant old bullet off a role the document DOES show, which is a
 * worse error than the one this fixes, and would reshuffle documents that are
 * currently right.
 *
 * Never a veto: a directly relevant old item still clears the bar, which is the
 * whole intent — old work does belong on a resume when it is what the job is
 * about.
 */
export function surfaceScore(candidate: Candidate, floor = 0): number {
	const age = candidate.age ?? 0;
	const aged =
		age <= RECENCY_GRACE ? 0 : RECENCY_PENALTY * ((age - RECENCY_GRACE) / (1 - RECENCY_GRACE));
	const held = candidate.profileOnly
		? HOLD_BACK_PENALTY.profile
		: candidate.templateHeldBack
			? HOLD_BACK_PENALTY.template
			: 0;

	// Charged against the MARGIN above the floor, not against the whole score.
	//
	// A cosine similarity does not start at zero — unrelated text sits around
	// 0.4, the floor is 0.50, and the median of what a resume shows measured
	// 0.53-0.58 on real jobs. So the entire meaningful range is a few hundredths
	// wide, and taking a quarter off the score takes an item to 0.435: below the
	// floor, below anything, a veto in all but name. Taking a quarter off what
	// it has EARNED above the floor is the same statement at the right scale,
	// and it works for the lexical fallback's small integers too.
	//
	// This is the shape, not the strength. Both were multiplicative first, and
	// both looked sane because they were measured against the lexical fallback,
	// where a floor of 1 and scores of 2 to 6 hide the difference.
	// Below the floor there is nothing earned to charge against, and returning
	// `floor` would RAISE it — enough to clear a bar that sits exactly on the
	// floor, which is what an empty document's bar does. Left alone instead.
	if (candidate.score <= floor) return candidate.score;
	return floor + (candidate.score - floor) * (1 - aged) * (1 - held);
}

/**
 * Whether a hidden item could be shown at all — the eligibility half of
 * surfacing, with the score left out.
 *
 * Shared with the warning about omitted evidence, which is the point. The two
 * already agreed on the bar and disagreed on this: the warning listed anything
 * hidden, so a bullet on a role tagged off the resume entirely was reported as
 * evidence the document leaves out. Its role is filtered before its bullets
 * are, so showing it was never possible — on a tailored version the "Put it
 * back" button beside it wrote an override that changed nothing. Three of the
 * four items warned about on one real resume were that.
 *
 * Absent `parentVisible` means "nothing above it to worry about", so only an
 * explicit false disqualifies.
 */
export function canSurface(candidate: Candidate): boolean {
	return (
		!candidate.visible &&
		!candidate.pinned &&
		isDroppable(candidate) &&
		candidate.parentVisible !== false
	);
}

/**
 * Whether the GENERATOR could show it — a wider question than canSurface, and
 * deliberately a different function.
 *
 * The two differ on one case: an item whose parent is hidden only because a
 * whitelist names another version. A one-click include cannot show it, because
 * an override on the item alone changes nothing while its parent is filtered
 * out first — which is why the warning strip still asks canSurface. A tailoring
 * RUN can, because it writes the parent's include in the same pass, so for it
 * the tag means what it says: "show this on X", not "keep it off everything
 * else".
 *
 * The three other reasons a parent can be hidden stay out. "CV only" and
 * profile-only are the applicant saying not on this document, and a whole role
 * is the shape of a history rather than its emphasis — that one is offered in
 * words instead, next to a button that turns it on. An alternative write-up
 * would put the same job on the page twice.
 */
/**
 * A side project the applicant keeps off resumes ("CV only", or off every
 * document) comes back only when the review marks it a MUST for this job.
 *
 * Priced instead (D13), it came back whenever it read as related, and a 2014
 * Django payments package reads as related to every Python posting: on the
 * tailoring golden set Adyengo and Taskwise printed on six jobs whose labels
 * said keep them off, three of them as "the last line naming" Flask or
 * Packages. A bullet is different: one held back is detail inside a role the
 * page already shows, and the CI-gate and security bullets come back that way
 * on the jobs that ask for them. A whole entry the applicant left off their
 * resume needs someone to judge that this job is about it, which is the
 * review's call rather than an embedding's. Without a review, it stays off.
 *
 * A role's project is the same kind of entry: a block of its own under the
 * role, not a line inside it, and the projects a profile already had were all
 * put off documents when they could first print (2026-12). Pricing would have
 * brought them back on every job they read like, which is most of them.
 *
 * Anything kept off EVERY document waits too, bullets included (2026-12-23).
 * Priced at half, such a bullet came back on a resume by reading like the
 * posting. A CV has no page limit, so nothing would have stopped it there, and
 * the two have to agree (see NO_PAGE_LIMIT). No golden-set resume printed one,
 * so the price was protecting nothing.
 */
export function waitsForMust(candidate: Candidate): boolean {
	if (candidate.profileOnly) return true;
	return (
		(candidate.entityType === OVERRIDE_ENTITIES.sideProject ||
			candidate.entityType === OVERRIDE_ENTITIES.roleProject) &&
		candidate.templateHeldBack === true
	);
}

export function canBringBack(candidate: Candidate): boolean {
	return (
		!candidate.visible &&
		!candidate.pinned &&
		isDroppable(candidate) &&
		(candidate.parentVisible !== false || candidate.parentHeldBack === 'version')
	);
}

/**
 * Whether an item is past even a run's reach, and its container therefore worth
 * naming to the applicant.
 *
 * The third member of the canSurface / canBringBack family, and the strictest,
 * because it is the one that argues with a decision rather than filling a gap:
 * "you keep this role off this document, and it holds work this job asks
 * about". Three things it insists on that surfacing does not —
 *
 * - the hold must be the applicant's own (`template`/`profile`); a container
 *   hidden by a version tag is reachable and gets brought back, not reported;
 * - `bar`, the median of what the document prints, not the floor. The floor
 *   means "somewhat about this job", which most of a career is, and this claim
 *   cannot ask for less evidence than surfacing a single bullet does;
 * - age vetoes. Everywhere else age is a discount (D9), because a job can be
 *   about exactly the old thing. A role is the exception: which era a resume
 *   covers is one judgement, not a per-job one.
 */
export function beyondReach(candidate: Candidate, floor: number, bar: number): boolean {
	if (candidate.visible || canBringBack(candidate)) return false;
	if (candidate.parentHeldBack !== 'template' && candidate.parentHeldBack !== 'profile') {
		return false;
	}
	if ((candidate.age ?? 0) >= OLD_ENOUGH_TO_LEAVE_ALONE) return false;
	return surfaceScore(candidate, floor) >= bar;
}
