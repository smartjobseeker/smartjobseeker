/**
 * The rows of the resume tab, where the choices are shown and undone.
 */

/**
 * One item as the editing panel reads it: what it is, whether the document
 * prints it, and who decided that.
 *
 * It covers what a run never decided about too, since this is the only place
 * to change that for one job.
 */
export interface ItemRow {
	entityType: string;
	entityId: number;
	label: string;
	/** Whether this document prints it. */
	on: boolean;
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
