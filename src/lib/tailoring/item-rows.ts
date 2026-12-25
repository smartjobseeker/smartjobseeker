/**
 * The rows of the resume tab, where the choices are shown and undone.
 */
import { OVERRIDE_ENTITIES, type OverrideAction } from '#lib/version-overrides.ts';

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
