/**
 * The level a job's title says, for when nothing else does: a feed without a
 * field for it, or a card on a results page that has not been opened.
 *
 * Only the clear words rule a job out: "lead" is also in "Lead Generation", and
 * "staff" in "Chief of Staff". Of 113 imported jobs these ruled out, 112 had
 * been left unscored for their level and the other scored 55 (2026-12-31).
 */
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import type { ExperienceLevel } from '../ats/types.js';

const LEVEL_WORDS: Partial<Record<ExperienceLevel, string[]>> = {
	entry: [
		'junior',
		'jr',
		'intern',
		'internship',
		'trainee',
		'apprentice',
		'apprenticeship',
		'working student',
		'werkstudent',
		'stagiair',
		'praktikant',
		'praktikum'
	],
	mid: ['medior', 'mid level'],
	senior: ['senior', 'sr']
};

/** With one of these a wanted level is in the title after all: "Senior / Lead Engineer". */
const ALSO_LEVEL: Record<ExperienceLevel, string[]> = {
	entry: LEVEL_WORDS.entry!,
	mid: LEVEL_WORDS.mid!,
	senior: LEVEL_WORDS.senior!,
	lead: ['lead', 'principal', 'staff', 'head'],
	executive: ['executive', 'director', 'chief', 'vp']
};

const NOT_A_LEVEL = ['senior living', 'senior care', 'senior home'];

/**
 * The words that rule a title out for someone who wants these levels, and those
 * that keep it in all the same.
 */
export function titleLevelWords(wanted: ExperienceLevel[]): { others: string[]; keep: string[] } {
	const others = (Object.keys(LEVEL_WORDS) as ExperienceLevel[])
		.filter((level) => !wanted.includes(level))
		.flatMap((level) => LEVEL_WORDS[level]!);
	return { others, keep: [...wanted.flatMap((level) => ALSO_LEVEL[level]), ...NOT_A_LEVEL] };
}

const find = (title: string, words: string[]) =>
	title.match(
		new RegExp(
			`(?<![\\p{L}\\p{N}])(?:${words.map((w) => w.replace(' ', '[\\s-]+')).join('|')})(?![\\p{L}\\p{N}])`,
			'iu'
		)
	)?.[0] ?? null;

/**
 * The word with which a title says a level outside the wanted ones ("Junior"),
 * or null when it says none, or a wanted one as well.
 *
 * @param experienceLevels as the match settings have them; none is any level
 */
export function otherLevelInTitle(
	title: string | null | undefined,
	experienceLevels: string[]
): string | null {
	const wanted = toExperienceBuckets(experienceLevels) as ExperienceLevel[];
	if (!title || wanted.length === 0) return null;
	const { others, keep } = titleLevelWords(wanted);
	if (others.length === 0 || find(title, keep)) return null;
	return find(title, others);
}
