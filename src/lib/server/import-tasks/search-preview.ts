/**
 * The search the add form starts with, and what it would find: the keywords as
 * they are typed, with the places and filters a task made now would get
 * (`quick-task.ts`).
 */
import { desc, eq } from 'drizzle-orm';
import { firstSearch, usualKeywords, type FirstSearch } from '#lib/import-tasks/first-search.ts';
import { searchSummary } from '#lib/import-tasks/task-summary.ts';
import { toExperienceBuckets } from '#lib/job-platforms/search-filters.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles, search_tasks } from '#lib/server/db/schema.ts';
import { feedCriteriaFrom, withPreferences, withReach } from '#lib/server/feed/feed-query.ts';
import { countPostings, type PostingCount } from '#lib/server/feed/postings.ts';
import { readMatchPreferences, type MatchPreferences } from '#lib/server/job/match-preferences.ts';
import { readReach } from '#lib/server/job/preference-fit-store.ts';

function feedSearch(
	preferences: MatchPreferences,
	from: { keywords: string | null; profileTitle: string | null }
): FirstSearch {
	return firstSearch({
		...from,
		isFeed: true,
		searchable: true,
		newSite: false,
		skills: [],
		workLocation: preferences.work_location,
		remoteOnly: preferences.remote_only,
		places: preferences.places
	});
}

export interface SuggestedSearch {
	/** The usual ones of the profile's tasks, or the profile's title. */
	keywords: string;
	/** The places and filters that come with it, in words. Null when there are none. */
	fromPreferences: string | null;
}

export async function suggestedSearch(profileId: number): Promise<SuggestedSearch> {
	const [preferences, profile, tasks] = await Promise.all([
		readMatchPreferences(profileId),
		db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { title: true }
		}),
		db.query.search_tasks.findMany({
			where: eq(search_tasks.profile_id, profileId),
			columns: { search_term: true },
			orderBy: desc(search_tasks.date_created)
		})
	]);
	const search = feedSearch(preferences, {
		keywords: usualKeywords(tasks.map((task) => task.search_term)),
		profileTitle: profile?.title ?? null
	});
	// Not a filter of the task: a job of another level is left out whatever it says.
	const levels = toExperienceBuckets(preferences.experience_levels);
	const filters = {
		...search.filters,
		...(levels.length > 0 && { experience_level: levels })
	};
	const narrowed = !!search.places || Object.keys(filters).length > 0;
	return {
		keywords: search.keywords ?? '',
		fromPreferences: narrowed
			? searchSummary(
					{
						search_places: search.places,
						search_remote_anywhere: search.remoteAnywhere,
						search_filters: filters
					},
					{ isFeed: true, usesPlace: true }
				)
			: null
	};
}

/** What the keywords would find on each of these feeds, by its key. */
export async function previewCounts(
	profileId: number,
	keywords: string | null,
	feeds: string[]
): Promise<Map<string, PostingCount>> {
	const [preferences, reach] = await Promise.all([
		readMatchPreferences(profileId),
		readReach(profileId)
	]);
	const search = feedSearch(preferences, { keywords, profileTitle: null });
	const criteria = feedCriteriaFrom({
		search_term: search.keywords,
		search_location: null,
		search_places: search.places,
		search_remote_anywhere: search.remoteAnywhere,
		search_filters: search.filters,
		max_jobs: null
	});
	return countPostings(withPreferences(withReach(criteria, reach), preferences), profileId, feeds);
}
