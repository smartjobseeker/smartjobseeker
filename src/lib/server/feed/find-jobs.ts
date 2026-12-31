/**
 * What a feed run imports: the postings the search and the match settings allow,
 * and, when that is next to nothing, those outside the filters of the task.
 */
import { withPreferences, loosened, type FeedCriteria } from './feed-query.js';
import { countPostings, queryPostings, type Hit } from './postings.js';

/** Fewer than this and the search looks further. */
export const FEW_JOBS = 5;

interface Search {
	profileId: number;
	provider: string;
	skipExisting: boolean;
	settings: Parameters<typeof withPreferences>[1];
	/**
	 * Whether it may look further. Not on a schedule: a daily search of the last
	 * 24 hours finds little on most days, and should not bring in old jobs then.
	 */
	mayLoosen: boolean;
}

const jobs = (n: number) => (n === 1 ? '1 job' : `${n} jobs`);

export async function findJobs(
	asked: FeedCriteria,
	{ profileId, provider, skipExisting, settings, mayLoosen }: Search
): Promise<{ hits: Hit[]; notes: string[] }> {
	let criteria = withPreferences(asked, settings);
	let hits = await queryPostings(criteria, profileId, skipExisting, provider);
	const notes: string[] = [];

	const enough = Math.min(FEW_JOBS, criteria.limit);
	const strict = hits.length;
	let without: string | null = null;
	for (const wider of mayLoosen && strict < enough ? loosened(criteria) : []) {
		const found = new Set(hits.map((hit) => hit.id));
		const more = (await queryPostings(wider.criteria, profileId, skipExisting, provider))
			.filter((hit) => !found.has(hit.id))
			.slice(0, criteria.limit - hits.length);
		if (more.length) {
			// The ones that fit best stay in front.
			hits = [...hits, ...more];
			criteria = wider.criteria;
			without = wider.without;
		}
		if (hits.length >= enough) break;
	}
	if (without) {
		notes.push(
			`${strict ? `Only ${jobs(strict)}` : 'No jobs'} within the filters of this import, so it also searched without its ${without} and found ${hits.length - strict} more.`
		);
	}

	const count = async (c: FeedCriteria) =>
		(await countPostings(c, profileId, [provider], skipExisting)).get(provider)!.jobs;
	const [all, fitting] = await Promise.all([
		count({ ...criteria, preferences: undefined }),
		count(criteria)
	]);
	if (all > fitting) {
		notes.push(
			`Left out ${jobs(all - fitting)} that ${all - fitting === 1 ? 'does' : 'do'} not fit your Job Preferences.`
		);
	}
	return { hits, notes };
}
