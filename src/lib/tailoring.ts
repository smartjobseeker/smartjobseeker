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

import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { type Candidate, type Decision, isDroppable, siblingKey } from './tailoring/candidates';
import type { SelectionOptions } from './tailoring/budget';
import { canBringBack, surfaceScore, waitsForMust } from './tailoring/surface';

export {
	DROPPABLE_ENTITIES,
	siblingKey,
	type Candidate,
	type Decision
} from './tailoring/candidates';
export {
	type SelectionOptions,
	PAGE_BUDGETS,
	NO_PAGE_LIMIT,
	FIT_ATTEMPTS,
	LOOSEN_ATTEMPTS,
	LOOSEN_EPSILON,
	TAIL_RESTORE_ATTEMPTS,
	TAIL_RESTORE_MISSES,
	tightenBudget,
	chooseBudget,
	DEFAULT_SELECTION
} from './tailoring/budget';
export {
	surfaceBar,
	RECENCY_PENALTY,
	HOLD_BACK_PENALTY,
	RECENCY_GRACE,
	ROLE_FLOOR,
	roleFloorFor,
	OLD_ENOUGH_TO_LEAVE_ALONE,
	surfaceScore,
	canSurface,
	waitsForMust,
	canBringBack,
	beyondReach
} from './tailoring/surface';
export {
	type ItemRow,
	type ItemSection,
	type ItemGroup,
	type SkillWordRow,
	undoneDecision,
	baseOnByItem,
	keptAsBase
} from './tailoring/item-rows';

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
