/**
 * What the selection chooses from, and what it answers per item.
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

export function isDroppable(candidate: Candidate): boolean {
	return DROPPABLE_ENTITIES.includes(candidate.entityType);
}
