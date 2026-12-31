/**
 * L3: what the model is shown of the selection, and what its answer is allowed to change.
 */
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import {
	canBringBack,
	chooseBudget,
	DEFAULT_SELECTION,
	DROPPABLE_ENTITIES,
	NO_PAGE_LIMIT,
	PAGE_BUDGETS,
	PROMOTION_MARGIN,
	selectForJob,
	surfaceScore,
	type Candidate,
	type Decision,
	type SelectionOptions
} from '#lib/tailoring.ts';
import type { DocumentSections } from '#lib/resume-templates.ts';
import { normalizeSkill } from '#lib/skills.ts';
import { semanticScoreUnitsByLine, poolKey } from '#lib/server/documents/content-embeddings.ts';
import {
	promptJobDescription,
	type CompactableJob,
	type PromptDescription
} from '#lib/server/jobs/compact-description.ts';
import { text, type ProfileRow, asStringArray } from './shared';
import { buildCandidates, scoreCandidates, embedTextFor, postingLines } from './candidates';
import { conceptResolver, markCoverage } from './coverage';

/**
 * How many shortlist lines the model is shown at most.
 *
 * It was 40, and on one application all 40 were proposed drops: 28 of them a
 * role's technologies, whose fate no verdict changes, and the rest the lines
 * already being cut. The skill group being dropped and every line staying on
 * the page were past the cut, so the review never saw the page it was
 * reviewing. With only the lines a verdict can change (see shortlistFor), a
 * two-page profile here comes to about 50; 80 shows all of it, and the
 * priority in shortlistFor decides what goes past that.
 */
const SHORTLIST_LIMIT = 80;

/**
 * L3. The model's opinions folded back in as adjusted scores and flags, so the
 * deterministic selector — not the model — has the last word on every hard rule.
 *
 * Three verdicts, because two could not say anything the trim would hear:
 *
 * - **drop** sinks the candidate below any floor, so it goes first.
 * - **keep** lifts a line on the document to the floor and no further. That
 *   rescues a skill group from the group rule, which is absolute at the floor,
 *   and does nothing for a line already above it: the page trim ranks
 *   everything above the floor by score.
 * - **must** is the one a trim hears. It sets `vouched`, which defers the line
 *   until everything unmarked has gone (see selectForJob). It is the only way
 *   the review can keep a line the page would otherwise cut, and the reason it
 *   exists is one application, where the two bullets about leading and mentoring
 *   a team went for space against a job that asked for coaching.
 *
 * Only for the refs the model was shown (`shown`): an echoed or invented ref
 * that happens to name a real item is discarded, not applied.
 */
export interface ModelVerdict {
	/** "must", "keep" or "drop", as the model said it. */
	action: string;
	reason: string;
}

export function applyModelOpinions(
	candidates: Candidate[],
	opinions: Array<{ ref: string; action: string; reason: string }>,
	floor: number,
	/** The refs on the shortlist. Omitted, every candidate counts as shown. */
	shown?: Set<string>,
	/**
	 * How many musts are still a selection — see mustLimitFor. Past it, the
	 * musts on the best-scored lines stop counting first; past twice it, none
	 * count, and the trim falls back to the ranker's order, which is what a run
	 * with no review does.
	 */
	mustLimit = Infinity
): { candidates: Candidate[]; verdicts: Map<string, ModelVerdict>; mustsIgnored: number } {
	const verdicts = new Map<string, ModelVerdict>();
	const byRef = new Map(candidates.map((c) => [refFor(c), c]));
	const adjusted = new Map<string, Partial<Candidate>>();

	const usable = opinions
		.map((opinion) => ({
			opinion,
			ref: String(opinion.ref).trim(),
			action: String(opinion.action).trim().toLowerCase()
		}))
		.filter(({ ref }) => (!shown || shown.has(ref)) && byRef.get(ref)?.pinned === false);

	// Marking most of the page essential is not a choice between lines, and
	// protecting all of it protects nothing: the same arithmetic as the coverage
	// guarantee, which once protected 40 of 66 lines and changed no output. So
	// past twice the limit every must is read as keep.
	//
	// A few over is a slip, not that, and reading all of them as keeps threw away
	// eight real choices to refuse a ninth: 3 of 42 reviews on the tailoring
	// golden set marked 9 against a limit of 8 (2026-10-11). So up to twice the
	// limit, the musts on the best-scored lines stop counting first. A high score
	// prints anyway, as the prompt tells the model, so a must there protects
	// nothing; the ones that count are where the review overrules the ranker,
	// which is what musts are for. The prompt keeps the stricter "none of them
	// count", which is what holds the model to the limit.
	const mustRefs = [
		...new Set(usable.filter(({ action }) => action === 'must').map(({ ref }) => ref))
	];
	const scoreOf = (ref: string) => byRef.get(ref)?.score ?? 0;
	const honoured = new Set(
		mustRefs.length <= mustLimit
			? mustRefs
			: mustRefs.length > 2 * mustLimit
				? []
				: [...mustRefs].sort((a, b) => scoreOf(a) - scoreOf(b)).slice(0, mustLimit)
	);

	for (const { opinion, ref, action } of usable) {
		const candidate = byRef.get(ref);
		if (!candidate) continue;
		if (action === 'drop') {
			adjusted.set(ref, { score: floor - Math.abs(floor) - 1, vetoed: true });
		} else if (action === 'keep' || action === 'must') {
			const vouched = action === 'must' && honoured.has(ref);
			// The lift is only for something already ON the document. "Keep" about
			// a hidden item means "I have no objection", not "add it" — but a lift
			// to the floor is exactly what the surfacing bar reads as "add it", and
			// the model says keep to most of the shortlist. It surfaced three filler
			// side projects onto an AI role and pushed real bullets off the page to
			// make room for them. A must on a hidden item the run already surfaced
			// protects it in the trim; it never makes an item eligible, except a side
			// project held off resumes, which only a must brings back (waitsForMust).
			if (!candidate.visible && !vouched) continue;
			adjusted.set(ref, {
				...(candidate.visible ? { score: Math.max(candidate.score, floor) } : {}),
				...(vouched ? { vouched: true } : {})
			});
		} else {
			continue;
		}
		// The action is carried with the reason, not thrown away. A reason is only
		// worth printing next to a decision that agrees with it — see where these
		// are applied.
		const reason = text(opinion.reason);
		if (reason) verdicts.set(ref, { action, reason });
	}

	return {
		candidates: candidates.map((c) => {
			const change = adjusted.get(refFor(c));
			return change === undefined ? c : { ...c, ...change };
		}),
		verdicts,
		mustsIgnored: mustRefs.length - honoured.size
	};
}

/** Stable handle for one candidate, used in the shortlist the model sees. */
export function refFor(candidate: Pick<Candidate, 'entityType' | 'entityId'>): string {
	const short =
		candidate.entityType === OVERRIDE_ENTITIES.achievement
			? 'bullet'
			: candidate.entityType === OVERRIDE_ENTITIES.sideProject
				? 'project'
				: candidate.entityType === OVERRIDE_ENTITIES.roleProject
					? 'roleproject'
					: candidate.entityType === OVERRIDE_ENTITIES.skillCategory
						? 'skillgroup'
						: // Its own name: a role's technology is a different table from the
							// skills block, and the two share id space no more than a bullet and
							// a project do.
							candidate.entityType === OVERRIDE_ENTITIES.technology
							? 'tech'
							: 'skill';
	return `${short}:${candidate.entityId}`;
}

/**
 * How much of an item's text the model sees per line. Enough for a project
 * summary (measured: 197-268 characters on this profile), short enough that
 * SHORTLIST_LIMIT lines stay a shortlist rather than a document.
 */
const SHORTLIST_DETAIL_CHARS = 300;

/**
 * What the review can change: the trimmable prose, and the skill groups the
 * group rule drops. Not a role's technologies, which the tech-line rule keeps or
 * drops on `covers` alone, so a verdict about one is read by nothing — on
 * one application they were 28 of the 40 lines shown, labelled `skill:`, and the
 * model's attention went on them. Not a pinned skill, which nothing removes.
 */
const REVIEWED_ENTITIES = new Set<string>([...DROPPABLE_ENTITIES, OVERRIDE_ENTITIES.skillCategory]);

/**
 * How many lines the review may mark essential: about one in five, never more
 * than eight. Eight covers the handful of things a posting asks for with a
 * line of evidence each; past that a must is no longer a choice. See
 * applyModelOpinions, which sheds the extra musts from the best-scored lines,
 * and honours none past twice the limit.
 */
export function mustLimitFor(lines: number): number {
	return Math.max(1, Math.min(8, Math.round(lines / 5)));
}

export interface Shortlist {
	/** One line per item, in the order the document prints them. */
	text: string;
	/** The refs it shows, so a verdict about anything else is discarded. */
	refs: Set<string>;
	/** How many lines the review may mark essential. */
	mustLimit: number;
	/**
	 * Shown lines the coverage guarantee is holding: ref → the asked skills it
	 * is the last printed line naming. A drop on one of them releases those
	 * skills (see reviewedSelection).
	 */
	heldFor: Map<string, string[]>;
}

/**
 * The lines the model is asked to judge: every line whose fate its verdict can
 * change, in the order the document prints them.
 *
 * "Can change" is narrower than "is a candidate", and the difference was most of
 * what the model was shown on one application — a role's technologies, decided
 * by a rule that reads no score (see REVIEWED_ENTITIES). Hidden items the run
 * cannot surface are left out for the same reason; they used to be listed as
 * "keep", which told the model the page held lines it did not.
 *
 * The proposal says what the selection would print: keep when it prints, drop
 * when it does not. That covers the trimmed lines and the hidden ones it would
 * have surfaced but had no room for, which a must can still save.
 *
 * In print order so the model reads the page the way a reader does, a role at a
 * time, and can see a ten-year role left holding three minor lines. Order used
 * to be "proposed drops first, then nearest the floor", so a truncated list kept
 * the doubtful lines. That priority now only decides what goes when there are
 * more than SHORTLIST_LIMIT lines, which a page of prose seldom reaches once the
 * technologies are out.
 */
export function shortlistFor(
	candidates: Candidate[],
	decisions: Decision[],
	floor: number
): Shortlist {
	const key = (c: { entityType: string; entityId: number }) => `${c.entityType}:${c.entityId}`;
	const excluded = new Set(decisions.filter((d) => d.action === 'exclude').map(key));
	const included = new Set(decisions.filter((d) => d.action === 'include').map(key));

	/** Whether the selection prints it; null when no verdict could change that. */
	const prints = (c: Candidate): boolean | null => {
		if (c.pinned || !REVIEWED_ENTITIES.has(c.entityType)) return null;
		if (c.visible) return !excluded.has(key(c));
		// A bullet on a role the run brings back prints with it, unless trimmed.
		const ridesAlong =
			c.visibleIfParentShown === true &&
			c.parentType !== undefined &&
			c.parentId !== null &&
			included.has(`${c.parentType}:${c.parentId}`);
		if (ridesAlong) return !excluded.has(key(c));
		if (included.has(key(c))) return true;
		// Surfaced and then trimmed for room: the trim is the only thing between
		// it and the page, and the trim is what a must speaks to.
		if (canBringBack(c) && surfaceScore(c, floor) >= floor) return false;
		return null;
	};

	const reviewed = candidates
		.map((c, order) => ({ c, order, prints: prints(c) }))
		.filter((x): x is { c: Candidate; order: number; prints: boolean } => x.prints !== null);

	// Over the limit, the doubtful lines stay: what is on the page and proposed
	// for removal first, then whatever sits nearest the floor.
	const proposedDrop = (x: (typeof reviewed)[number]) => x.c.visible && !x.prints;
	const kept = new Set(
		[...reviewed]
			.sort(
				(a, z) =>
					Number(proposedDrop(z)) - Number(proposedDrop(a)) ||
					Math.abs(a.c.score - floor) - Math.abs(z.c.score - floor)
			)
			.slice(0, SHORTLIST_LIMIT)
			.map((x) => x.order)
	);
	const shown = reviewed.filter((x) => kept.has(x.order));

	// The printed lines that are the last on the page naming something the job
	// asked for, which the selector's coverage guarantee holds whatever their
	// score. The review is told, with the word the line says it in, because the
	// guarantee cannot tell a line that shows a skill from one that mentions it.
	// On one application it held StateKit for "Version Control" on "open-sourced
	// on GitHub", and cut the Smart Job Seeker project to make room.
	const printedEvidence = reviewed.filter(
		(x) => x.prints && DROPPABLE_ENTITIES.includes(x.c.entityType)
	);
	const heldFor = new Map<string, string[]>();
	for (const { c } of shown) {
		if (!printedEvidence.some((x) => x.c === c)) continue;
		const alone = (c.covers ?? []).filter(
			(req) => !printedEvidence.some((x) => x.c !== c && x.c.covers?.includes(req))
		);
		if (alone.length > 0) heldFor.set(refFor(c), alone);
	}
	const heldNote = (c: Candidate, skills: string[]) =>
		`, the last line naming ${skills
			.map((req) => {
				const as = c.coveredAs?.[req];
				return as && normalizeSkill(as) !== normalizeSkill(req) ? `${req} (as "${as}")` : req;
			})
			.join(' and ')}`;

	const text = shown
		.map(({ c, prints }) => {
			// What it says, not what it is called. Asked to judge "StateKit" against
			// a web-components job, the model called it a likely unrelated hobby
			// project; its summary names Lit web components in the first six words.
			const said = (c.detail || c.label).replace(/\s+/g, ' ');
			const held = heldFor.get(refFor(c));
			const proposal = prints ? `keep${held ? heldNote(c, held) : ''}` : 'drop';
			return `${refFor(c)} | ${said.slice(0, SHORTLIST_DETAIL_CHARS)} | ${c.score.toFixed(2)} | ${proposal}`;
		})
		.join('\n');

	return {
		text,
		refs: new Set(shown.map(({ c }) => refFor(c))),
		mustLimit: mustLimitFor(shown.length),
		heldFor
	};
}

/**
 * What the review prompt is filled with.
 *
 * The posting goes in whole, or compacted when it is long, and never clipped.
 * It was cut at 4,000 characters, and one application's posting ended at
 * "Je beschikt over: * Minimaal h": the list of what the job asks for, with the
 * line about coaching development teams in it, never reached the model.
 * promptJobDescription is how the writing prompts already handle a long posting:
 * it drops boilerplate and keeps the employer's own wording.
 *
 * The two skills lists stay apart. Joined, "Team Coaching" read as a requirement
 * as much as "Azure DevOps" did, and the model could not weigh a nice-to-have as
 * one.
 */
export function selectionPromptVariables(opts: {
	title: unknown;
	company: unknown;
	description: PromptDescription;
	required: string[];
	preferred: string[];
	/** How they asked to be presented (directivesText for `documents`); '' for nothing. */
	positioning?: string;
	shortlist: Shortlist;
}): Record<string, string> {
	const posting = text(opts.description.text);
	return {
		'job.summary': [
			text(opts.title),
			text(opts.company),
			posting,
			opts.description.compacted && posting ? '(This is a shortened copy of the posting.)' : ''
		]
			.filter(Boolean)
			.join('\n'),
		'job.skills_required': opts.required.join(', ') || 'none listed',
		'job.skills_preferred': opts.preferred.join(', ') || 'none listed',
		positioning: opts.positioning ?? '',
		must_limit: String(opts.shortlist.mustLimit),
		shortlist: opts.shortlist.text
	};
}

/**
 * Give each decision the model's wording — but only where the model AGREES with
 * what the document did.
 *
 * It does not have to agree. The page budget re-selects AFTER the model has
 * spoken, so a "keep" the model argued for can still lose its line for space,
 * and the row is then an exclusion carrying a sentence written to defend the
 * item. Measured on one application: *"excluded — shows you ensured uptime and
 * performance of critical services, relevant to scaling SaaS backends"*, which
 * reads as the document arguing with itself.
 *
 * Where they disagree the deterministic reason stands, because it is the rule
 * that actually decided — "trimmed to fit the page — the least relevant line
 * left". Silence about the model's opinion is better than quoting it as though
 * it had won.
 */
export function applyVerdictReasons(
	decisions: Decision[],
	verdicts: Map<string, ModelVerdict>
): Decision[] {
	for (const decision of decisions) {
		const verdict = verdicts.get(refFor(decision));
		if (!verdict) continue;
		const agrees =
			decision.action === 'exclude'
				? verdict.action === 'drop'
				: verdict.action === 'keep' || verdict.action === 'must';
		if (agrees) decision.reason = verdict.reason;
	}
	return decisions;
}

/**
 * Why a skill was pinned onto the document, in the job's own terms.
 *
 * Says which list asked for it, because "this job requires Jira" about a
 * nice-to-have claims more than the posting did. And it carries the
 * counter-argument when there is one: a keyword search already finds "AWS"
 * inside "AWS EC2", so that include is a judgement about human readers, and the
 * diff should let it be reviewed as one.
 */
export function pinnedReason(c: Candidate): string {
	const asked =
		c.pinnedFor === 'preferred'
			? `this job lists ${c.label} as a plus`
			: `this job requires ${c.label}`;
	return c.carriedBy ? `${asked} — “${c.carriedBy}” already carries the word` : asked;
}

/** The job's side of a tailoring run: what it is ranked and reviewed against. */
export type SelectionJob = CompactableJob & {
	title: string | null;
	company: string | null;
	skills_required: unknown;
	skills_preferred: unknown;
	responsibilities: unknown;
};

/** Everything a run decides before the model is asked. See prepareSelection. */
export interface PreparedSelection {
	/** Ranked, before the review. */
	candidates: Candidate[];
	ranker: 'semantic' | 'lexical';
	floor: number;
	/** One page or two (chooseBudget) for a resume, NO_PAGE_LIMIT for a CV. */
	budgetChars: number;
	/** The pages a resume is fitted to; null for a CV, which has no limit. */
	targetPages: number | null;
	/** What the job is ranked against, which the wording pass reuses. */
	query: { text: string; skills: string[] };
	/** The rules and reasons every selection in a run is made with. */
	options: (budget: number) => SelectionOptions;
	/** The selection the review is shown, resume-sized for a CV too. */
	deterministic: Decision[];
	shortlist: Shortlist;
	/** What the review prompt is filled with; null when there is nothing to review. */
	promptVariables: Record<string, string> | null;
	/** Asked skills taken for granted for this applicant, which hold no line (markCoverage). */
	takenForGranted: string[];
}

/**
 * Everything a tailoring run decides before the model is asked: the
 * candidates, their scores, the page budget, the first selection and the review
 * prompt.
 *
 * Split out of the run so the tailoring golden set (cloud
 * `scripts/golden/tailoring`) measures the code that ships rather than a copy
 * of it. The set hands in a frozen profile, job and posting, asks the model
 * itself (real calls, repeated), and reads the selection at a fixed budget
 * where a run renders pages.
 */
export async function prepareSelection(inputs: {
	profileId: number;
	profile: ProfileRow;
	job: SelectionJob;
	docType: string;
	/** The version this one builds on, already resolved (see defaultBaseSlug). */
	baseSlug: string;
	/**
	 * What the template it is sent in prints, already resolved
	 * (documentSectionsFor): the golden set hands in its frozen answer.
	 */
	sections: DocumentSections;
	/** The posting as the review prompt shows it. Omitted, promptJobDescription fetches it. */
	description?: PromptDescription;
	/**
	 * How they asked to be presented, as the review prompt shows it. The golden
	 * set hands in none: it measures the review itself, and what someone asks
	 * for changes which lines are right.
	 */
	positioning?: string;
}): Promise<PreparedSelection> {
	const { profileId, profile, job, docType, baseSlug, sections } = inputs;
	const requiredSkills = asStringArray(job.skills_required);
	const preferredSkills = asStringArray(job.skills_preferred);
	const querySkills = [...requiredSkills, ...preferredSkills];
	const query = {
		text: [
			text(job.title),
			text(job.job_description),
			asStringArray(job.responsibilities).join('\n')
		]
			.filter(Boolean)
			.join('\n'),
		skills: querySkills
	};

	const built = buildCandidates(
		profile,
		docType,
		baseSlug,
		requiredSkills,
		await conceptResolver(profile, querySkills),
		sections,
		preferredSkills,
		query.text,
		text(job.title)
	);
	const takenForGranted = await markCoverage(built, profile, requiredSkills, preferredSkills);
	const scored = await scoreCandidates(profileId, built, query);
	const { ranker, floor } = scored;
	// A role's technologies are scored against the posting's lines, not the
	// whole of it: a name answers one thing a posting asks for, and the rest of
	// the posting is about other things. Their best line is their score, which
	// only the tech-line pass reads. Whole-posting scores stand where this
	// cannot run.
	const byLine =
		ranker === 'semantic'
			? await semanticScoreUnitsByLine(
					profileId,
					scored.candidates
						.filter((c) => c.entityType === OVERRIDE_ENTITIES.technology)
						.map((c) => ({
							unitType: c.entityType,
							unitId: c.entityId,
							subId: 0,
							embedText: embedTextFor(c)
						})),
					postingLines(job),
					{ unitType: 'job_line', unitId: job.id }
				)
			: null;
	const candidates = byLine
		? scored.candidates.map((c) => {
				const best = byLine.get(poolKey(c.entityType, c.entityId));
				return c.entityType === OVERRIDE_ENTITIES.technology && best !== undefined
					? { ...c, score: best }
					: c;
			})
		: scored.candidates;

	const otherLabel = docType === 'cv' ? 'resume' : 'CV';
	const groupDropReason = (c: Candidate) => {
		const count = c.label.split(':')[1]?.split(',').length ?? 0;
		return count > 0
			? `none of these ${count} skills is what this job asks for`
			: 'this job asks for none of the skills in this group';
	};
	// An old item that got here cleared a higher bar than a recent one, and the
	// applicant is the one who decided it was old news — so the row says which
	// judgement is being overruled, not just that something was added.
	const OLD_ENOUGH_TO_SAY = 0.5;
	const surfacedReason = (c: Candidate) => {
		const dated = (c.age ?? 0) >= OLD_ENOUGH_TO_SAY ? 'older work, but ' : '';
		// Nothing makes room on a CV, so there it did not outrank anything.
		const why = docType === 'cv' ? 'it speaks to this job' : 'it outranks what it displaces here';
		if (c.profileOnly) {
			return `${dated}kept off your documents, and this job is about it`;
		}
		return c.templateHeldBack
			? `${dated}kept for your ${otherLabel} only, and ${why}`
			: `${dated}not on the version this builds on, and ${why}`;
	};
	// A single word, so the reason has to carry the whole case: which line it
	// left, and that the rule was a lookup rather than a verdict on the word.
	const technologyDropReason = (c: Candidate) =>
		c.covers?.length
			? `another name on this line already answers ${c.covers.join(' and ')}`
			: 'not among the names on this line this job is most about';
	// A restored role is the largest thing a run can do, so the row says what
	// bought it: the role names itself in the diff, and the bullet that earned
	// it is the part the applicant will want to check.
	const restoredParentReason = (child: Candidate) => {
		const bullet = child.label.split(': ').slice(1).join(': ') || child.label;
		return `on your ${otherLabel} version only, and this job asks about “${bullet}”`;
	};
	// One page or two, decided by how much this applicant has rather than by a
	// setting they would have to understand. The fit pass then holds the document
	// to it by rendering, which is the only thing that actually knows.
	//
	// A CV has no page limit. Its review still judges the resume-sized selection:
	// the verdicts then mean the same on both documents, and the choices it is
	// asked to make (what is essential, what is no help) are only choices when
	// room is short.
	const pageBudget = chooseBudget(candidates);
	const unlimited = docType === 'cv';
	const budgetChars = unlimited ? NO_PAGE_LIMIT : pageBudget;
	const targetPages = unlimited ? null : pageBudget === PAGE_BUDGETS.one ? 1 : 2;
	// Every selection a run makes is made with the same rules and reasons — the
	// first, the one after the model, and each the fit pass asks for. They were
	// three option lists, and the one after the model had lost
	// technologyDropReason.
	const options = (budget: number): SelectionOptions => ({
		floor,
		...DEFAULT_SELECTION,
		promotionMargin: PROMOTION_MARGIN[ranker],
		budgetChars: budget,
		pinnedReason,
		surfacedReason,
		groupDropReason,
		technologyDropReason,
		restoredParentReason
	});
	const deterministic = selectForJob(candidates, options(pageBudget));
	const shortlist = shortlistFor(candidates, deterministic, floor);
	const promptVariables = shortlist.text
		? selectionPromptVariables({
				title: job.title,
				company: job.company,
				description: inputs.description ?? (await promptJobDescription(job, profileId)),
				required: requiredSkills,
				preferred: preferredSkills,
				positioning: inputs.positioning,
				shortlist
			})
		: null;

	return {
		candidates,
		ranker,
		floor,
		budgetChars,
		targetPages,
		query,
		options,
		deterministic,
		shortlist,
		promptVariables,
		takenForGranted
	};
}

export interface ReviewedSelection {
	/** The candidates with the model's verdicts folded in. */
	candidates: Candidate[];
	verdicts: Map<string, ModelVerdict>;
	/** Musts read as keeps because the review marked more than its limit. */
	mustsIgnored: number;
	/** Whether an answer was applied; false is the deterministic selection. */
	modelReviewed: boolean;
	/** Asked skills no line is held for, because the review dropped the line that was. */
	released: string[];
	/** The selection at a budget, carrying the model's reasons where it agreed. */
	select: (budget: number) => Decision[];
}

/**
 * The model's parsed answer applied to a prepared selection.
 *
 * Null, or an answer with no list in it, leaves the deterministic selection
 * standing: a version built from the deterministic layers alone is a worse
 * suggestion, not a broken one.
 *
 * The bare array is handled HERE rather than in the wire schema. gpt-oss
 * answers a single-key object with a naked array often enough to plan for, but
 * a coercion inside the schema is the wrong place for it: the schema is also
 * what gets converted for providers that take a JSON Schema, where a
 * preprocess/transform breaks the conversion. Groq's json_object mode rejects a
 * top-level array at the API before we ever see it, so this covers the
 * providers that let one through.
 */
export function reviewedSelection(prepared: PreparedSelection, answer: unknown): ReviewedSelection {
	const opinions = Array.isArray(answer)
		? answer
		: (answer as { decisions?: unknown } | null)?.decisions;
	if (!Array.isArray(opinions)) {
		return {
			candidates: prepared.candidates,
			verdicts: new Map(),
			mustsIgnored: 0,
			modelReviewed: false,
			released: [],
			select: (budget) => selectForJob(prepared.candidates, prepared.options(budget))
		};
	}
	const applied = applyModelOpinions(
		prepared.candidates,
		opinions as Array<{ ref: string; action: string; reason: string }>,
		prepared.floor,
		prepared.shortlist.refs,
		prepared.shortlist.mustLimit
	);

	// A drop on a line the shortlist said was held for a skill is a verdict on
	// that claim: the line names the skill only in passing, or the skill needs
	// no line for this job. So the skill is released, and no line is held for
	// it. Freeing the line alone would hand the guarantee to the next line
	// naming the skill the same way: on one application, from StateKit's
	// "open-sourced on GitHub" to the "100+ GitHub stars" of Django Admin
	// Relation Links. A drop on any other line frees nothing; the model was
	// not told it was the last.
	const vetoed = new Set(applied.candidates.filter((c) => c.vetoed).map((c) => refFor(c)));
	const released = new Set(
		[...prepared.shortlist.heldFor]
			.filter(([ref]) => vetoed.has(ref))
			.flatMap(([, skills]) => skills)
	);
	const candidates =
		released.size === 0
			? applied.candidates
			: applied.candidates.map((c) =>
					c.covers?.some((req) => released.has(req))
						? { ...c, covers: c.covers.filter((req) => !released.has(req)) }
						: c
				);

	return {
		candidates,
		verdicts: applied.verdicts,
		mustsIgnored: applied.mustsIgnored,
		modelReviewed: true,
		released: [...released],
		// Re-run the same selector: the model changed scores, not rules.
		select: (budget) =>
			applyVerdictReasons(selectForJob(candidates, prepared.options(budget)), applied.verdicts)
	};
}
