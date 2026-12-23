/**
 * Choosing what a job-tailored resume shows — the deterministic half.
 *
 * A tailored version is a SELECTION over the profile the applicant already
 * wrote, never new prose: it decides which bullets, projects and skills print
 * for one job. That constraint is the point. A selection cannot invent
 * experience, it can be reviewed at a glance, and every decision can be
 * explained by the data that produced it.
 *
 * Three of the four layers in planning/TAILORED-VERSIONS.md live here, because
 * they are pure and therefore testable:
 *
 *   L0  hard rules — what must show, and what may never be dropped
 *   L2  fit to the page — length is the scarce resource, and the ONLY reason
 *       anything is removed. Relevance ranks what goes first; it does not
 *       decide how much goes, or a document with room to spare gets cut for
 *       nothing (see the trim pass)
 *   ordering — lead with the bullet this job cares about
 *
 * L1 (semantic relevance) arrives as a score per candidate, and L3 (the model)
 * only ever re-decides what this file short-listed; both live server-side.
 *
 * The rule that shapes the whole thing: only ACHIEVEMENTS and PROJECTS (side
 * projects, and the projects printed under a role) can be dropped. Roles and education are not droppable — omitting a job
 * misrepresents a history rather than focusing it, and that is the line between
 * a tailored resume and a dishonest one. Enforcing it by leaving them out of
 * the droppable set is stronger than checking for it afterwards. Skills are
 * likewise never dropped here: a single skill name is thin evidence to rank on,
 * and the downside of quietly removing one outweighs the tidiness.
 */

import { OVERRIDE_ENTITIES, type OverrideAction } from '#lib/version-overrides.ts';

/** Entities a selection may drop. Everything else can only be added. */
export const DROPPABLE_ENTITIES: string[] = [
	OVERRIDE_ENTITIES.achievement,
	OVERRIDE_ENTITIES.sideProject,
	OVERRIDE_ENTITIES.roleProject
];

/**
 * Which items count as siblings, for the per-parent minimum and for promotion.
 *
 * A role holds two kinds of droppable item, its bullets and its projects, and
 * both carry the role's id as their parent. Counted together, a role could keep
 * its minimum with one project and no bullets, and promoting a project would
 * write a sort index into the bullets' order. So the kind is part of the key.
 */
export function siblingKey(candidate: Pick<Candidate, 'entityType' | 'parentId'>): string {
	return `${candidate.entityType}:${candidate.parentId ?? ''}`;
}

export interface Candidate {
	/** An $lib/version-overrides entity type. */
	entityType: string;
	entityId: number;
	/** What it belongs to — a bullet's role, a skill's category. Null if free-standing. */
	parentId: number | null;
	/** Human label, shown in the review diff. Short by design. */
	label: string;
	/**
	 * What the item actually SAYS, for the ranker, the coverage check and the
	 * model. Falls back to the label when an item's label is already its content.
	 *
	 * A skill category's label lists the skills in it, so for that one the label
	 * has always been both. A side project's label is its NAME — and the name is
	 * the least informative thing about it.
	 * The consequence, measured on one real job: the model was handed the eight
	 * characters "StateKit" and asked whether they fit a web-components role,
	 * answered "likely unrelated hobby project", and dropped the one item in the
	 * profile written for exactly that rendering model. "Taskwise" — a Python
	 * REST API package — went the same way against a Python/FastAPI/NoSQL post.
	 *
	 * The applicant cannot fix that from their side. A project has no bullets to
	 * add; its summary IS the content, and the summary was the part nothing read.
	 *
	 * A bullet's label was taken to carry its text as well, and carries the first
	 * 80 characters of it: enough for one line in a list, and short of where a
	 * bullet names what it was built with. So a bullet has a detail too, and it
	 * is the whole text. See buildCandidates.
	 */
	detail?: string;
	/** Rough printed length, the currency L2 spends. */
	chars: number;
	/** Whether the version this one is built on already prints it. */
	visible: boolean;
	/**
	 * Whether the thing it hangs off prints — the bullet's role, the skill's
	 * category. Including an item whose parent is filtered out changes nothing,
	 * because the parent is filtered first, so a decision about it would claim
	 * the document changed when it didn't. Absent means "no parent to worry
	 * about".
	 */
	parentVisible?: boolean;
	/**
	 * The entity type of that parent, so a decision can speak about IT — a role
	 * brought back needs an include row of its own, or the row for the bullet
	 * inside it is a claim about a document that will not print it.
	 */
	parentType?: string;
	/**
	 * Why the parent doesn't print, when it doesn't. One boolean could not tell
	 * these apart, and they are not the same statement:
	 *
	 * - `template` — "CV only" on a resume. The applicant said not on this
	 *   document.
	 * - `profile` — off every document (`!resume` + `!cv`).
	 * - `alternative` — a second write-up of a role that IS printing, held on
	 *   another version. Bringing it back would put the same job on the page
	 *   twice.
	 * - `version` — hidden only because its whitelist names a version this
	 *   document is not. That one is not a judgement about this document at all;
	 *   it says "show it on X", and a job-tailored version is as entitled to it
	 *   as X was.
	 */
	parentHeldBack?: 'template' | 'profile' | 'version' | 'alternative';
	/**
	 * Whether this item's OWN tags would print it once its parent printed.
	 *
	 * A hidden parent hides everything under it, so `visible` cannot answer
	 * "what does this role bring with it". Restoring a role prints these for
	 * free — the tags that hid them named the parent — so they have to enter the
	 * page budget with everything else rather than appearing after it is spent.
	 */
	visibleIfParentShown?: boolean;
	/**
	 * How far back this item sits, 0 for current work and 1 for as far back as
	 * this profile goes. Absent means unknown, which is treated as current:
	 * missing dates are not evidence of age.
	 *
	 * Scaled by the applicant's own history rather than in years, and capped by
	 * years as well — see ageScale in tailor-version.ts. Both have to agree that
	 * something is old before it counts as old, so a three-year career does not
	 * have its first job treated as ancient and a forty-year one does not have
	 * everything before last decade written off.
	 */
	age?: number;
	/**
	 * For a bullet: how many bullets its role keeps however tight the page is.
	 * Absent means the plain minimum (`minPerParent`). See roleFloorFor.
	 */
	roleFloor?: number;
	/**
	 * For a role's technology: the skill group it sits in on the applicant's
	 * skills block ("AI & LLM engineering"), which is what the ranker reads it
	 * with. A bare name has little for an embedding to read; the group says
	 * which kind of thing it is. Absent when no group holds the name.
	 */
	area?: string;
	/**
	 * Whether the applicant has held it off documents entirely — the `!resume`
	 * plus `!cv` pair. The most emphatic thing the tag vocabulary can say, and
	 * graded accordingly: still not a veto, because a job can be about exactly
	 * the thing somebody keeps for interviews.
	 */
	profileOnly?: boolean;
	/**
	 * Whether a base-template tag holds it off this document — "CV only, not on
	 * my resume" — rather than a version tag.
	 *
	 * Not a veto. That tag usually means "too much detail for a short document",
	 * which is a judgement about focus, and focus is precisely what a targeted
	 * resume revisits: an item that outranks half of what this one prints has
	 * earned the space, and something weaker loses it to the page budget. It is
	 * carried so the decision can SAY where the item came from, because that is
	 * the one a reader will want to check. A side project held back this way
	 * waits for the review's must instead (waitsForMust).
	 */
	templateHeldBack?: boolean;
	/**
	 * Must appear: a skill this job requires that the applicant has. Pinned
	 * candidates are included whatever their relevance score says.
	 */
	pinned: boolean;
	/**
	 * Which of the job's two lists pinned a skill. Absent means required.
	 *
	 * A preferred skill is pinned the same way, because the hidden entry the
	 * applicant keeps for exactly this wording is worth printing for a job that
	 * names it as a plus, and an ATS scores a match on either list. The reason
	 * line is what differs: "this job requires Jira" would claim more than the
	 * posting did.
	 */
	pinnedFor?: 'required' | 'preferred';
	/**
	 * Required skills this item NAMES — directly, or through the skill graph.
	 *
	 * Pinning answers "is this skill on the page". Nothing answered "is the
	 * EVIDENCE for it on the page", so a bullet reading *"Scaled the platform to
	 * thousands of orders per minute by optimizing SQL & Python"* was trimmed off
	 * a resume for a job whose required list contains both SQL and Python, by
	 * name. It lost on cosine to lines that read more like the posting — which is
	 * exactly what cosine is for, and exactly what it cannot see past.
	 *
	 * Empty for most items and unset when there is no job to compare against.
	 */
	covers?: string[];
	/**
	 * The word this item names each of its `covers` by: "GitHub" for Version
	 * Control, reached through the graph. Shown to the review on a line the
	 * coverage guarantee is holding, which is how it tells a line that shows the
	 * skill from one that mentions it in passing (see shortlistFor).
	 */
	coveredAs?: Record<string, string>;
	/**
	 * The model review marked it essential for this job: the trim treats it like
	 * the last line naming a requirement, so everything unmarked goes first and
	 * the page still has the final word.
	 *
	 * This is how the review protects anything at all. Its "keep" only lifts a
	 * score to the floor, and the page trim ranks everything above the floor by
	 * score, so a keep changed nothing for a line already above it. Measured on
	 * one application: a job listing team coaching as a plus, and the two bullets
	 * about leading and mentoring a team were cut on cosine (0.56 and 0.55) by a
	 * trim the model had no say in. Set by applyModelOpinions in tailor-version.ts.
	 */
	vouched?: boolean;
	/**
	 * The model review said it does not help for this job. Its score is sunk
	 * below any floor, which is what makes it go first, so the score no longer
	 * says anything a reason line could quote.
	 */
	vetoed?: boolean;
	/** L1 relevance to this job. Comparable within one run, not across runs. */
	score: number;
	/**
	 * Where a pinned candidate should land among its siblings, when appending it
	 * would read wrong: a skill surfaced for this job belongs beside the ones it
	 * relates to, not tacked onto the end of the category. An index in the list
	 * the document already shows — see orderByOverrides. Null appends.
	 */
	anchor?: number | null;
	/**
	 * A skill the document already prints that carries this one's name as a
	 * whole word. Metadata for the reason line, not an input to any rule: the
	 * decision still stands, it just gets to say the case against itself.
	 */
	carriedBy?: string | null;
	/**
	 * For a skill group: the word in the job's title that names it, the group's
	 * own name ("AI") or a skill it prints ("Python"). The title is the one line
	 * of a posting that says what the job IS, so it decides which group leads
	 * the skills block before any count does (see leadingGroup).
	 */
	titledAs?: string;
}

export interface Decision {
	entityType: string;
	entityId: number;
	action: OverrideAction;
	/** Per-version order; null leaves the item's own global sort alone. */
	sort: number | null;
	/** Why — carried into the sidecar and shown to the applicant. */
	reason: string;
}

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

/**
 * How many items may be promoted within one group — two for a short role, more
 * for a long one, never more than four.
 *
 * A flat two was the whole answer while the cap's job was keeping the diff
 * reviewable. It reads differently against a role with eleven printed bullets:
 * the third most relevant thing this applicant did there still lands fifth, and
 * a reader who stops after the first few lines never reaches it. Scaling with
 * the group keeps the same promise — a handful of rows, not a re-sort — at the
 * size where a handful means something.
 */
export function promotionsFor(siblings: number): number {
	return Math.min(2 + Math.floor(siblings / 6), 4);
}

/**
 * How much better a promoted item must be than the one it displaces.
 *
 * Scaled per ranker, like the floor, because the two live on different numbers.
 *
 * - **semantic** — unrelated text sits near 0.4, the floor is 0.50, and the
 *   median of what a resume shows measured 0.53-0.58 on real jobs, so the whole
 *   meaningful range is a few hundredths wide and 0.02 is a real part of it.
 *   Below that the bullets of one role are indistinguishable: they describe the
 *   same job, so they embed close together, and sorting on the difference is
 *   sorting on noise.
 * - **lexical** — the fallback scores two points per matched word (title tokens
 *   double, body tokens deduped against them), so a margin of 2 says "at least
 *   one more word in common with this job" — the smallest difference that
 *   exists at all.
 */
export const PROMOTION_MARGIN = { semantic: 0.02, lexical: 2 } as const;

/**
 * There is no cap on how many hidden items a version may surface.
 *
 * There was one, of three, on the reasoning that needing more meant the base
 * was the wrong version for this job. That reasoning assumed a base is a
 * content boundary. It is not the useful thing about one: version tags say
 * "this is my Django resume", which is an answer for a CLASS of jobs, and the
 * whole point of tailoring is that this job is not a class. The page budget is
 * the honest limit, and the surfacing bar is the honest quality gate.
 */

/**
 * Skill groups a document always keeps, however little the job wants them. A
 * skills section that empties out reads as a gap rather than as focus.
 *
 * A cap was tried here instead — keep the best two — to buy the page back. It
 * does shrink the section, but not enough to matter: see budgetChars.
 */
const MIN_SKILL_GROUPS = 2;

/**
 * How many technologies a role's TECH line keeps whatever the job asks for.
 *
 * The line has the same job as the skills block — it is read as a keyword list,
 * not as prose — and it is diluted the same way: measured on this profile the
 * eight roles carry 5 to 26 entries each, 119 in total, and the longest renders
 * to about three printed lines of names nobody asked about. But a role stripped
 * to the two words a posting happens to use reads as a role with no stack, so
 * the floor is what stops focus turning into a gap.
 *
 * Six, from the same measurement: it leaves the three shortest lines (5, 7 and
 * 11 entries) untouched, which is the right answer for a line a reader can
 * already take in at a glance, and it is where the four long ones stop looking
 * like an inventory.
 */
const MIN_TECH_PER_ROLE = 6;

/**
 * How much of a long TECH line stays: half of it, never fewer than
 * MIN_TECH_PER_ROLE and never more than fourteen, with the applicant's first
 * three names always among them.
 *
 * It was six, filled first by the names the skill graph tied to the job's
 * skill lists. On one application, an AI-heavy posting whose lists say "AI
 * Integration" and "Large Language Models", the graph tied seven of the AI
 * Engineer role's 28 names to "Back-end" or "Front-end Development" (Caddy,
 * Tailwind CSS, Groq among them), and nothing to RAG, Embeddings, MCP or LLM
 * evaluation, so the line kept a web server and dropped the work the job was
 * about. Half a line is enough to read as a stack and short enough not to read
 * as an inventory; fourteen is about two printed lines of names. The first
 * three are the role's own headline, which a job does not get to rewrite.
 */
export const TECH_LINE = { max: 14, headline: 3 } as const;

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

function isDroppable(candidate: Candidate): boolean {
	return DROPPABLE_ENTITIES.includes(candidate.entityType);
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

/**
 * Decide what this job's version shows, as a list of changes against what the
 * base version already prints.
 *
 * Only differences are returned: an item the base version shows and this one
 * keeps produces no row, so the sidecar stays a diff rather than a copy of the
 * profile. Ordering rows are emitted only when the relevance order actually
 * differs from the order the applicant already has.
 */
export function selectForJob(candidates: Candidate[], options: SelectionOptions): Decision[] {
	const { floor, minPerParent, budgetChars, promotionMargin } = options;
	const decisions: Decision[] = [];
	// Entity ids are per table, so the type has to be part of the key: bullet 12
	// and side project 12 both exist.
	const dropKey = (c: Candidate) => `${c.entityType}:${c.entityId}`;

	// ── L0: what must show ──
	for (const candidate of candidates) {
		if (!candidate.pinned || candidate.visible) continue;
		decisions.push({
			entityType: candidate.entityType,
			entityId: candidate.entityId,
			action: 'include',
			sort: candidate.anchor ?? null,
			reason: options.pinnedReason?.(candidate) ?? 'required by this job'
		});
	}

	// ── L0b: everything eligible enters, and the page decides ──
	//
	// Whether the base version prints an item used to be worth an INFINITE
	// bonus: what it showed printed unconditionally, what it hid had to beat the
	// median of what it showed. And that median came from the base too, so a
	// narrower base raised its own bar and locked more out. Measured on one job,
	// the finished document ranged from 33 items to 37 depending only on which
	// version it started from — four bullets and side projects that a generic
	// version's whitelist removed from a document tailored to one job.
	//
	// So the base stops deciding content. Everything eligible enters here, ranks
	// by relevance priced for what its tags claim and how long ago it was (see
	// surfaceScore), and the page budget takes back what does not fit. The base
	// still supplies the diff, the ordering, and the answer when two items are
	// alternatives — the things it is actually good for.
	//
	// One thing is still gated by tags alone: a whole ROLE. Adding one changes
	// the shape of a history rather than its emphasis, and "my resume covers the
	// last ten years" is not a per-job judgement. A bullet on a role this
	// document omits stays out — canSurface enforces that, and the item panel is
	// where a role gets turned on by hand.
	// The one threshold left, and it comes from the embedding model rather than
	// from the base: genuinely related to THIS job. It replaces a median that a
	// narrow base pushed upward, locking out items at 0.55 against a floor of
	// 0.50 — which is how a generic version's whitelist was still removing four
	// items from a document tailored to one job.
	//
	// It gates additions only. What the base already prints keeps printing until
	// the page says otherwise, because a below-floor bullet on your own resume
	// is your judgement about your own history, and making relevance a second
	// reason to drop is how a role ends up showing two lines.
	const surfaced = new Set<string>();
	for (const candidate of candidates.filter(
		(c) => canBringBack(c) && surfaceScore(c, floor) >= floor && (!waitsForMust(c) || c.vouched)
	)) {
		surfaced.add(dropKey(candidate));
	}

	// ── The parent comes back with it ──
	//
	// An include on a bullet whose role is filtered out is a row that changes
	// nothing: the filter meets the role first and never asks about the bullet.
	// That is why surfacing refused those items outright for a long time — the
	// only alternative was to lie in the diff.
	//
	// It refuses fewer now, because a RUN can write both rows at once (see
	// canBringBack), and one of the four reasons a role can be hidden is not a
	// statement about this document: a whitelist naming another version. So the
	// role is restored, and what it holds enters the page budget like anything
	// else — including the siblings that print for free once it does, or the
	// budget would be spent on a document smaller than the one that renders.
	const restored = new Map<number, Candidate>();
	for (const candidate of candidates) {
		if (!surfaced.has(dropKey(candidate)) || candidate.parentId === null) continue;
		if (candidate.parentVisible !== false) continue;
		if (!restored.has(candidate.parentId)) restored.set(candidate.parentId, candidate);
	}
	const ridesAlong = new Set(
		candidates
			.filter(
				(c) =>
					c.parentId !== null &&
					restored.has(c.parentId) &&
					c.visibleIfParentShown === true &&
					!surfaced.has(dropKey(c))
			)
			.map(dropKey)
	);

	// Everything the document would print once L0 has had its say.
	const kept = candidates.filter(
		(c) => c.visible || c.pinned || surfaced.has(dropKey(c)) || ridesAlong.has(dropKey(c))
	);
	const droppable = kept.filter(isDroppable);

	// How many droppable siblings each parent has, so a role cannot be emptied.
	const keptPerParent = new Map<string, number>();
	for (const candidate of droppable) {
		const group = siblingKey(candidate);
		keptPerParent.set(group, (keptPerParent.get(group) ?? 0) + 1);
	}

	const dropped = new Set<string>();

	function canDrop(candidate: Candidate): boolean {
		// Surfaced items are NOT exempt. They were, back when at most three of them
		// existed; uncapped, exempting them would have the page eaten by additions
		// while the curated lines they displace get trimmed to make room — the
		// document gutted to fit its own extras. They compete like everything
		// else, and one that loses simply never gets an include row.
		if (candidate.pinned) return false;
		const siblings = keptPerParent.get(siblingKey(candidate)) ?? 0;
		// A free-standing group (side projects share a null parent) keeps one, so
		// the section does not silently disappear; a role keeps minPerParent
		// bullets, or more when it is long and recent (roleFloorFor). A role's
		// projects keep none: the bullets already say what the role was, and a
		// project is detail under it.
		const floorForParent =
			candidate.entityType === OVERRIDE_ENTITIES.roleProject
				? 0
				: candidate.parentId === null
					? 1
					: Math.max(minPerParent, candidate.roleFloor ?? 0);
		return siblings > floorForParent;
	}

	function drop(candidate: Candidate, reason: string) {
		dropped.add(dropKey(candidate));
		const group = siblingKey(candidate);
		keptPerParent.set(group, (keptPerParent.get(group) ?? 1) - 1);
		// An item the base version doesn't print needs no exclusion row — it is
		// already absent, and a row saying so would be noise in the diff. A
		// ride-along is the exception: its role is being restored, so it WILL
		// print unless this says otherwise.
		if (!candidate.visible && !ridesAlong.has(dropKey(candidate))) return;
		decisions.push({
			entityType: candidate.entityType,
			entityId: candidate.entityId,
			action: 'exclude',
			sort: null,
			reason
		});
	}

	// ── Skills: drop a group this job has no use for ──
	//
	// The one part of a tailored document that used to be identical on every
	// version. Not a space decision — the group costs a line either way (its
	// chars are zero, see buildCandidates) — but a dilution one: the skills
	// block is read as a keyword list, and a data role listing Vue and Shopify
	// among fifty-nine entries is asking the reader to do the filtering.
	//
	// Absolute rather than comparative, unlike the prose trim: "this job asks
	// for none of these" is a statement about the job, not about how full the
	// page is. A group holding a required skill — printed OR about to be
	// surfaced — is pinned and never reaches here, because the filter meets the
	// category before the skills in it and dropping one would take the required
	// skill with it. The section keeps a floor so it cannot vanish.
	const groups = candidates.filter((c) => c.entityType === OVERRIDE_ENTITIES.skillCategory);
	let groupsLeft = groups.length;
	for (const group of [...groups].sort((a, z) => a.score - z.score)) {
		if (groupsLeft <= MIN_SKILL_GROUPS) break;
		if (group.pinned || group.score >= floor) continue;
		groupsLeft -= 1;
		decisions.push({
			entityType: group.entityType,
			entityId: group.entityId,
			action: 'exclude',
			sort: null,
			reason:
				options.groupDropReason?.(group) ?? 'this job asks for none of the skills in this group'
		});
	}

	// ── A role's TECH line: the same dilution, one level down ──
	//
	// The line is the skills block written again per role, and it was the one
	// printed list no tailoring decision could touch. Same argument as the group
	// pass above, and deliberately the same SHAPE: absolute rather than
	// comparative, because "this job asks nothing about Firebug" is a statement
	// about the job and not about how full the page is.
	//
	// It ranks by relevance, which for a while it did not. A bare name embedded
	// against a whole posting says little, so the keep rule was a lookup:
	// does this name answer something the posting asked for, itself or through
	// the skill graph (`covers`). The lookup is only as good as the lists the
	// posting was boiled down to, and an AI posting listing "AI Integration"
	// answered none of RAG, Embeddings or LLM evaluation (see TECH_LINE). Each
	// name is now scored with its skill group beside it ("RAG (AI & LLM
	// engineering)"), against each line of the posting, keeping its best (see
	// prepareSelection), and that ranks well enough to choose by. The lookup
	// adds nothing to the rank: on one application its ties were what kept
	// Tailwind CSS above RAG, a promotion margin being the whole difference.
	//
	// Kept, in this order: the applicant's first TECH_LINE.headline names, then
	// the best-ranked up to the line's budget, then, past the budget if need be,
	// one name for each skill the line answers. Dropping the last name that
	// answers a skill takes the job's own word off the role; dropping the fifth
	// of five takes nothing.
	//
	// Below `MIN_TECH_PER_ROLE` nothing is touched. Costs the budget nothing
	// directly (chars are zero, as for a skill group), but a shorter line is
	// genuinely shorter on the page, and the fit pass renders the document — so
	// the space comes back as pages measured rather than as characters guessed.
	//
	// Skipped entirely when nothing in this run covers anything, which is what a
	// missing job looks like from here: with no requirements to answer, every
	// name is equally unasked-for and the rule would empty every line down to the
	// floor for no reason at all.
	if (candidates.some((c) => c.covers?.length)) {
		const byRole = new Map<number | null, Candidate[]>();
		for (const t of candidates.filter((c) => c.entityType === OVERRIDE_ENTITIES.technology)) {
			if (!t.visible) continue;
			byRole.set(t.parentId, [...(byRole.get(t.parentId) ?? []), t]);
		}
		for (const line of byRole.values()) {
			if (line.length <= MIN_TECH_PER_ROLE) continue;
			const budget = Math.min(
				TECH_LINE.max,
				Math.max(MIN_TECH_PER_ROLE, Math.ceil(line.length / 2))
			);
			const kept = new Set(line.slice(0, TECH_LINE.headline));
			const ranked = line
				.map((t, order) => ({ t, order }))
				.filter(({ t }) => !kept.has(t))
				.sort((a, z) => z.t.score - a.t.score || a.order - z.order)
				.map(({ t }) => t);
			for (const t of ranked) {
				if (kept.size >= budget) break;
				kept.add(t);
			}
			const answered = new Set([...kept].flatMap((t) => t.covers ?? []));
			for (const t of ranked) {
				const missing = (t.covers ?? []).filter((req) => !answered.has(req));
				if (kept.has(t) || missing.length === 0) continue;
				kept.add(t);
				for (const req of missing) answered.add(req);
			}
			for (const t of line) {
				if (kept.has(t)) continue;
				decisions.push({
					entityType: t.entityType,
					entityId: t.entityId,
					action: 'exclude',
					sort: null,
					reason: options.technologyDropReason?.(t) ?? 'this job asks nothing about it'
				});
			}
		}
	}

	// ── L1 + L2: trim the least relevant until the document fits ──
	//
	// Relevance decides the ORDER; the page decides how much. These used to be
	// two passes, and the first one dropped everything under an absolute
	// relevance floor whether or not the document needed the room. That floor is
	// a retrieval threshold — it answers "somewhat about this job", not "worth a
	// line" — and the model sinks a score under it to vote drop, so between them
	// they cut a 26-item document to 8: a quarter of a page, every role sitting
	// on the sibling minimum, which exists to stop a role being emptied and is
	// not a target. Nothing was gained by the space.
	//
	// So budgetChars is now the whole control rather than a backstop that rarely
	// bound. A document that fits keeps what it has, and tailoring it is a matter
	// of what leads and which held-back skills to surface; a document that does
	// not fit loses its weakest lines first, which is the judgement the ranker
	// and the model are actually good for.
	const printedChars = () =>
		kept.filter((c) => !dropped.has(dropKey(c))).reduce((sum, c) => sum + c.chars, 0);

	// Worst first, and between two the job values equally, the older one — the
	// only place age touches what a document already shows, and only as a
	// tiebreak, so relevance still ranks and the page budget still decides.
	const worstFirst = [...droppable].sort(
		(a, z) => surfaceScore(a, floor) - surfaceScore(z, floor) || (z.age ?? 0) - (a.age ?? 0)
	);

	/**
	 * Whether something ELSE still on the page names everything this item names.
	 *
	 * The guarantee is "don't drop the last line naming a skill the job asked
	 * for", not "keep anything that mentions one". The difference is the whole
	 * design: on one real job, 40 of 66 candidates named a required skill —
	 * because `Python`, `SQL`, `APIs`, `JSON` and `Git` are on the required list
	 * and on half a twenty-year career — so protecting all of them protects
	 * nothing and just re-sorts the same trim. Protecting the LAST one is
	 * self-limiting: once a requirement has a line of evidence, further lines
	 * naming it get nothing.
	 *
	 * "Something else" means another LINE OF EVIDENCE, which is what the sentence
	 * above says and what the code did not: a `covers` is set on anything whose
	 * words name a requirement, and that includes the skills block. A skill
	 * candidate labelled `Python` names Python by definition, and a skill
	 * CATEGORY's label lists every skill in the group — so `Backend: Python,
	 * Django, Node.js, …` names most of a posting on its own. Measured on
	 * one application, all seven requirements had a non-prose candidate naming
	 * them, so this returned true for every item and the guarantee below never
	 * once fired. A keyword list is the claim; a bullet is the evidence for it,
	 * and only the second is what this protects.
	 */
	const coveredElsewhere = (c: Candidate) =>
		!c.covers?.length ||
		c.covers.every((req) =>
			kept.some(
				(k) => k !== c && isDroppable(k) && !dropped.has(dropKey(k)) && k.covers?.includes(req)
			)
		);

	/**
	 * Why a line left, worked out when it leaves, because that is when the claim
	 * is true or false.
	 *
	 * "The last line naming SQL" used to be written on every trimmed line that
	 * named a requirement, whether or not another line still did. One application
	 * had it on five lines for the same requirement, which no reader can square.
	 * And a line the review vetoed had its sunk score quoted as relevance:
	 * "off-topic for this job (-1.00)" is the model's verdict wearing the
	 * ranker's number.
	 */
	const trimReason = (c: Candidate) => {
		const score = `(${c.score.toFixed(2)})`;
		if (c.vetoed) return 'the review judged it no help for this job';
		if (c.covers?.length && !coveredElsewhere(c)) {
			return `trimmed to fit the page — the last line naming ${c.covers.join(' and ')}, and nothing cheaper was left`;
		}
		if (c.vouched) {
			return 'trimmed to fit the page — marked essential for this job, but nothing cheaper was left';
		}
		if (c.covers?.length) {
			return `trimmed to fit the page — another line still names ${c.covers.join(' and ')} ${score}`;
		}
		return c.score < floor
			? `the least relevant thing on a full page, and off-topic for this job ${score}`
			: `trimmed to fit the page — the least relevant line left ${score}`;
	};

	// A line the review marked essential waits with the last evidence. Both are
	// claims that the line matters more than its score says, and both give way
	// to the page once everything unclaimed has gone.
	const deferred: Candidate[] = [];
	for (const candidate of worstFirst) {
		if (printedChars() <= budgetChars) break;
		if (!canDrop(candidate)) continue;
		if (candidate.vouched || !coveredElsewhere(candidate)) {
			deferred.push(candidate);
			continue;
		}
		drop(candidate, trimReason(candidate));
	}

	// The page wins in the end. A guarantee that could overflow the document
	// would just move the failure somewhere the applicant cannot see it, so once
	// everything else is gone these go too — worst first, saying what is being
	// given up.
	//
	// canDrop is asked again because it was answered before the first pass ran.
	// A role's siblings can have gone since, and the minimum per role is not one
	// of the guarantees the page gets to override.
	for (const candidate of deferred) {
		if (printedChars() <= budgetChars) break;
		if (!canDrop(candidate)) continue;
		drop(candidate, trimReason(candidate));
	}

	// Same for a restored parent: written only if something under it survived the
	// trim, and before the item rows so the diff reads top-down.
	for (const [parentId, justifier] of restored) {
		if (!justifier.parentType) continue;
		const printsSomething = kept.some((c) => c.parentId === parentId && !dropped.has(dropKey(c)));
		if (!printsSomething) continue;
		decisions.push({
			entityType: justifier.parentType,
			entityId: parentId,
			action: 'include',
			sort: null,
			reason:
				options.restoredParentReason?.(justifier) ??
				'shown for this job — it holds work this job asks about, and a bullet cannot print without it'
		});
	}

	// The include rows for what was surfaced, written only now that the page has
	// had its say: an item surfaced and then trimmed never reached the document,
	// and a row announcing it was added would be a claim the applicant can check
	// and find false.
	for (const candidate of candidates) {
		const key = dropKey(candidate);
		if (!surfaced.has(key) || dropped.has(key)) continue;
		decisions.push({
			entityType: candidate.entityType,
			entityId: candidate.entityId,
			action: 'include',
			sort: null,
			reason: options.surfacedReason?.(candidate) ?? 'earned its place on the page for this job'
		});
	}

	// ── Ordering: lead with what this job cares about ──
	//
	// PROMOTION, not re-sorting. Ranking every bullet of a role by relevance
	// overrides an order the applicant chose deliberately, on score differences
	// that are often noise — and it writes a row per bullet, turning a reviewable
	// diff into a wall. Moving the one or two that genuinely speak to this job to
	// the front says the same thing in two rows, and the rest keep their order
	// for free: orderByOverrides leaves items without a sort behind the ones that
	// have it, in their original sequence.
	// Surfaced items sit out the promotion. Being added is already the strongest
	// thing this run can say about one, and a sort on top would file it in the
	// diff under "moved up" — a claim about an item that was not there to move.
	const survivors = kept.filter(
		(c) => isDroppable(c) && !dropped.has(dropKey(c)) && !surfaced.has(dropKey(c))
	);
	const byParent = new Map<string, Candidate[]>();
	for (const candidate of survivors) {
		const group = siblingKey(candidate);
		const list = byParent.get(group) ?? [];
		list.push(candidate);
		byParent.set(group, list);
	}
	for (const [, siblings] of byParent) {
		if (siblings.length < 2) continue;
		// Only genuinely relevant items are worth promoting; below the floor the
		// ordering would be reshuffling on noise.
		const leaders = [...siblings]
			.sort((a, z) => z.score - a.score)
			.slice(0, promotionsFor(siblings.length))
			.filter((c) => c.score >= floor);

		// Who each leader actually displaces — the first sibling not already at the
		// front, not `siblings[index]`. The two differ the moment anything moves:
		// promoting the third bullet to the top pushes the first down to position
		// one, so measuring the second promotion against the original occupant of
		// that slot compares it to an item that has already left.
		const placed: Candidate[] = [];
		for (const [index, candidate] of leaders.entries()) {
			const incumbent = siblings.find((s) => !placed.some((p) => dropKey(p) === dropKey(s)));
			if (!incumbent) break;
			// Already where relevance would put it: no row, but it holds the slot,
			// and the item behind it may still have something to say.
			if (dropKey(incumbent) === dropKey(candidate)) {
				placed.push(candidate);
				continue;
			}
			// A move has to be worth the row it writes. The cap keeps the diff
			// short; this keeps it TRUE — without it a bullet beating the one you
			// put first by a thousandth is announced as "the most relevant thing
			// you have for this job", which is a claim about a difference nobody
			// could see. Below the margin the applicant's order stands, and the
			// rest of this group stops here: the positions behind an unmoved item
			// are the applicant's answer too.
			if (candidate.score - incumbent.score < promotionMargin) break;
			placed.push(candidate);

			const existing = decisions.find(
				(d) => d.entityType === candidate.entityType && d.entityId === candidate.entityId
			);
			if (existing) {
				existing.sort = index;
				continue;
			}
			decisions.push({
				entityType: candidate.entityType,
				entityId: candidate.entityId,
				action: 'include',
				sort: index,
				reason:
					index === 0
						? 'the most relevant thing you have for this job — moved to the top'
						: 'also speaks to this job — moved up'
			});
		}
	}

	// ── The skills block: the group this job is about goes first ──
	//
	// The groups print in the applicant's order on every document, and that
	// order is a single answer for every job. The first line of the block is
	// the one a reader takes in, so a profile that leads with its AI group
	// leads with it for a Python role that asks for none of it. Same promise
	// as the promotion above: one row at most, and only when the gap is plain.
	const lead = leadingGroup(candidates, decisions);
	if (lead) {
		decisions.push({
			entityType: lead.group.entityType,
			entityId: lead.group.entityId,
			action: 'include',
			sort: 0,
			reason: lead.reason
		});
	}

	return decisions;
}

/**
 * How many more of the job's skills a group must hold than the group printed
 * first, before it takes the front of the skills block.
 *
 * Counted in skills the job named, not in cosine. A group's embedding text is a
 * list of names, and a list of names scores close to every posting in the same
 * trade, so the difference between two groups is mostly noise. And the group
 * scores the selector carries are flattened at 1 for any group holding a
 * required skill, which in a developer's profile is most of them. A count is
 * also what the reason line can say.
 *
 * Two, because one is a single word: a posting naming "Docker" in passing does
 * not make the DevOps line the headline of a backend CV.
 */
export const GROUP_LEAD_MARGIN = 2;

/**
 * The skill group to move to the front of the block, if any, and why.
 *
 * The job's title goes first. A first group the title names stays first; a
 * group the title names takes the front from one it does not, unless the first
 * holds more of the job's skills. Short of that, the group holding the most of
 * the job's skills moves, when it clears the first printed group by
 * GROUP_LEAD_MARGIN. Ties go to the applicant's order. A group this run drops is
 * out of it, and a run with nothing to count (no title word, `covers` unset
 * everywhere) moves nothing.
 */
function leadingGroup(
	candidates: Candidate[],
	decisions: Decision[]
): { group: Candidate; reason: string } | null {
	const dropped = new Set(
		decisions
			.filter((d) => d.entityType === OVERRIDE_ENTITIES.skillCategory && d.action === 'exclude')
			.map((d) => d.entityId)
	);
	const groups = candidates.filter(
		(c) => c.entityType === OVERRIDE_ENTITIES.skillCategory && c.visible && !dropped.has(c.entityId)
	);
	if (groups.length < 2) return null;
	const first = groups[0];
	if (first.titledAs) return null;

	const held = (c: Candidate) => c.covers?.length ?? 0;
	const most = (list: Candidate[]) => list.reduce((top, c) => (held(c) > held(top) ? c : top));

	const titled = groups.filter((c) => c.titledAs);
	if (titled.length > 0) {
		const best = most(titled);
		if (held(best) < held(first)) return null;
		return {
			group: best,
			reason: `the job title names it (“${best.titledAs}”): moved to the front`
		};
	}

	const best = most(groups);
	if (best === first || held(best) - held(first) < GROUP_LEAD_MARGIN) return null;
	return {
		group: best,
		reason: `holds ${held(best)} of the skills this job asks for, against ${held(first)} in the group you list first: moved to the front`
	};
}

/**
 * One item as the editing panel reads it: what it is, whether the document
 * prints it, and who decided that.
 *
 * The diff answers "what did tailoring change"; these answer "what is on it",
 * which is what you need to change something tailoring never decided about.
 */
export interface ItemRow {
	entityType: string;
	entityId: number;
	label: string;
	/** Whether this document prints it. */
	on: boolean;
	/**
	 * Whether the version this document builds on prints it: what "back the way
	 * it was" means for this item. Absent when that version can't be resolved,
	 * which is different from "it doesn't print there".
	 */
	baseOn?: boolean;
	/** Why it is in that state, in terms the applicant can act on. */
	reason: string;
	/** Who put it there: the version's own tags, this feature, or the applicant. */
	source: 'base' | 'tailoring' | 'user';
	/** Relevance to this job, or null when nothing scored it. */
	score: number | null;
	/**
	 * Kept off every document by the applicant's own tags. A skills block has
	 * dozens of these, and listing them beside the ones that print buries the
	 * list, so the panel folds them away.
	 */
	profileOnly?: boolean;
}

/** The parts of a document the panel lists, in the order it lists them. */
export type ItemSection = 'experience' | 'projects' | 'skills' | 'education' | 'references';

export interface ItemGroup {
	/** Stable key for the UI, and the parent this group's rows hang off. */
	key: string;
	section: ItemSection;
	entityType: string | null;
	entityId: number | null;
	title: string;
	/** Dates, for a role. */
	subtitle: string | null;
	/** Whether the section itself prints. A section that doesn't takes its rows with it. */
	on: boolean;
	/** Whether the base prints the group itself. See ItemRow.baseOn. */
	baseOn?: boolean;
	/**
	 * Said instead of letting the switches imply something false, like side
	 * projects on a template that has no projects section.
	 */
	note?: string | null;
	rows: ItemRow[];
	/**
	 * Words this document prints in a skill group that no skill on the profile
	 * holds: the job's own word for something the applicant has under another
	 * name. Skill groups only. See server/profile/skill-words.ts.
	 */
	words?: SkillWordRow[];
}

/** One of those words, as the panel lists it. */
export interface SkillWordRow {
	id: number;
	name: string;
	/** What it stands in for, as recorded when it was added. */
	reason: string;
	/**
	 * Whether it prints. Not when its group is off, and not when the document
	 * now prints a skill of that very name, which then speaks for it.
	 */
	on: boolean;
	/**
	 * Carried by a version this one builds on rather than written on it. Taking
	 * it off here would mean taking it off that version too, so the panel only
	 * says where it comes from.
	 */
	inherited: boolean;
	/** The skill it prints in front of; null is the end of its group. */
	beforeSkillId: number | null;
}

/**
 * What taking back one of tailoring's decisions leaves behind, recorded as the
 * applicant's own decision so the next regeneration can't make it again.
 *
 * Not always the opposite action. A "moved up" row is an include carrying a
 * position, and taking it back means "leave it where I had it", not "hide it":
 * the include stays and the position goes. A skill's position is where a
 * surfaced skill slots in beside its relatives, not a promotion, so taking one
 * back hides it again. And a wording pick taken back is an exclude on the pick:
 * the field then says what the version this one builds on says, which is the
 * profile's own value unless that version picked a wording itself.
 */
export function undoneDecision(row: { entity_type: string; action: string; sort: number | null }): {
	action: OverrideAction;
	reason: string;
} {
	if (row.entity_type === OVERRIDE_ENTITIES.fieldVariant) {
		return { action: 'exclude', reason: 'you took this wording back off' };
	}
	if (row.action === 'exclude') return { action: 'include', reason: 'you put this back' };
	if (row.sort !== null && row.entity_type !== OVERRIDE_ENTITIES.skill) {
		return { action: 'include', reason: 'you kept your own order' };
	}
	return { action: 'exclude', reason: 'you took this back off' };
}

/** What the base prints, per item and per group, keyed like an override row. */
export function baseOnByItem(groups: ItemGroup[]): Map<string, boolean> {
	const index = new Map<string, boolean>();
	for (const group of groups) {
		if (group.entityType && group.entityId !== null && group.baseOn !== undefined) {
			index.set(`${group.entityType}:${group.entityId}`, group.baseOn);
		}
		for (const row of group.rows) {
			if (row.baseOn !== undefined) index.set(`${row.entityType}:${row.entityId}`, row.baseOn);
		}
	}
	return index;
}

/**
 * Whether a decision leaves its item exactly the way the base version has it.
 *
 * Only the applicant writes these: a toggle or an undo that puts something back.
 * They are decisions, because a regeneration has to leave them alone, but they
 * are not changes, and a review listing them under "Now showing" would claim
 * the document gained something it always had. An item the panel doesn't list
 * has no known base, so its row counts as a change, as every row did before.
 */
export function keptAsBase(
	decision: {
		entityType: string;
		entityId: number;
		action: string;
		sort: number | null;
		source: string;
	},
	baseOn: Map<string, boolean>,
	/**
	 * The wordings the base prints, by variant id: the picks this version would
	 * inherit. Left out, the base is taken to pick none, which is true of every
	 * version that builds on nothing.
	 */
	baseWordings?: Set<number>
): boolean {
	if (decision.source !== 'user') return false;
	// A wording agrees with the base when it leaves the field saying what the
	// base says: picking the one the base picks, or taking back off one the base
	// does not pick. Taking off the base's own pick is a change — this document
	// then says the profile's value where the base says something else.
	if (decision.entityType === OVERRIDE_ENTITIES.fieldVariant) {
		return (decision.action === 'include') === (baseWordings?.has(decision.entityId) ?? false);
	}
	if (decision.sort !== null) return false;
	const base = baseOn.get(`${decision.entityType}:${decision.entityId}`);
	return base !== undefined && base === (decision.action === 'include');
}
