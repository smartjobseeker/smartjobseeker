/**
 * The level a job's title or its card on a results page says, for when nothing
 * else does: a feed without a field for it, or a job that has not been opened.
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

/**
 * With one of these a wanted level is in the title after all: "Senior / Lead
 * Engineer", "Mid/Senior Developer". Wider than the words that rule a job out,
 * since a word too many here only opens a job.
 */
const ALSO_LEVEL: Record<ExperienceLevel, string[]> = {
	entry: [...LEVEL_WORDS.entry!, 'entry', 'graduate'],
	mid: [...LEVEL_WORDS.mid!, 'mid', 'middle', 'intermediate'],
	senior: LEVEL_WORDS.senior!,
	lead: ['lead', 'principal', 'staff', 'head'],
	executive: ['executive', 'director', 'chief', 'vp', 'svp', 'evp', 'vice president']
};

const NOT_A_LEVEL = [
	'senior living',
	'senior care',
	'senior home',
	'senior housing',
	'senior citizen',
	'senior citizens'
];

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

/** What a site prints as a job's level, as its whole text or after a grade: "ICSC-10 - Mid level". */
const LABELS: [RegExp, ExperienceLevel][] = [
	[/^(?:internship|entry|entry[ -]level|junior|junior[ -]level)$/i, 'entry'],
	[/^(?:mid|middle|medior|mid[ -]level)$/i, 'mid'],
	[/^(?:senior|senior[ -]level)$/i, 'senior']
];

/**
 * The level a piece of text on a card states, when that is all it says. Higher
 * ones are left alone: what Impactpool calls "Executive" was mostly senior.
 */
export function levelLabel(text: string): { label: string; level: ExperienceLevel } | null {
	const label = text
		.trim()
		.split(/\s+-\s+/)
		.at(-1)!;
	const level = LABELS.find(([pattern]) => pattern.test(label))?.[1];
	return level ? { label, level } : null;
}

/**
 * The label with which a card states a level outside the wanted ones, or null
 * when it states none, or a wanted one as well, there or in the title.
 */
export function otherLevelOnCard(
	title: string | null | undefined,
	labels: string[],
	experienceLevels: string[]
): string | null {
	const wanted = toExperienceBuckets(experienceLevels) as ExperienceLevel[];
	const stated = labels.map(levelLabel).filter((found) => found !== null);
	if (wanted.length === 0 || stated.length === 0) return null;
	if (stated.some(({ level }) => wanted.includes(level))) return null;
	if (title && find(title, titleLevelWords(wanted).keep)) return null;
	return stated[0].label;
}
